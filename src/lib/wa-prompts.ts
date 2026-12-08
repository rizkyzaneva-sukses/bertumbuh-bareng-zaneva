import { COMPANY_BOOKS } from "./book-access";
import { prisma } from "./db";
import { markFinished, saveProgress } from "./reading";
import { wahaSendText, wahaFetchMessages, type SendText } from "./waha";
import { displayPhone } from "./phone";
import { jakartaHour } from "./dates";

/** Jam kirim pertanyaan (WIB) — sama dengan jendela pengingat jatuh tempo. */
export const SEND_FROM_HOUR = 8;
export const SEND_UNTIL_HOUR = 20;

/** Pertanyaan kedaluwarsa setelah 7 hari — lewat dari itu tidak dianggap lagi. */
export const PROMPT_TTL_MS = 7 * 86400000;

export type ParsedAnswer = { answer: "1" | "2"; page?: number };

/**
 * Baca balasan WhatsApp.
 *
 * Format yang diterima (sesuai permintaan Bos):
 * - `1`            → beres baca
 * - `2`            → belum selesai (tanpa lapor halaman)
 * - `2 (50)`       → belum selesai, baru sampai halaman 50
 *
 * Variasi yang dimaafkan: `2(50)`, `2 50`, `2 hal 50`, `2 halaman 50`, `2.`,
 * `2️⃣`. Yang WAJIB ditolak: pesan ngobrol biasa dan angka gabungan seperti
 * `12` atau "saya baca 1 buku 2 kali" — kalau longgar, percakapan sehari-hari
 * bisa tak sengaja menandai buku selesai.
 */
export function parseAnswer(raw: string): ParsedAnswer | null {
  // Buang variation selector & keycap supaya emoji angka ikut terbaca.
  const t = (raw ?? "").replace(/[\uFE0F\u20E3]/g, "").trim();
  if (!t) return null;

  // 1 / 1. / 1!
  if (/^1\s*[.!]?$/.test(t)) return { answer: "1" };

  // 2 / 2. — belum selesai tanpa halaman
  if (/^2\s*[.!]?$/.test(t)) return { answer: "2" };

  // 2 (50) · 2(50) · 2 50 · 2 hal 50 · 2 halaman 50
  const m = t.match(/^2\s*[(\[]?\s*(?:(?:hal(?:aman)?|hlm|page|p)\s*)?(\d{1,4})\s*[)\]]?$/i);
  if (m) {
    const page = Number(m[1]);
    if (Number.isFinite(page)) return { answer: "2", page };
  }

  return null;
}

const label = (name: string, phone: string) => name.trim() || (phone ? `kak ${displayPhone(phone)}` : "Sahabat");

/** Teks pertanyaan setelah buku dikembalikan — sengaja SINGKAT (gaya chat, bukan surat). */
export function afterReturnText(name: string, title: string, totalPages?: number | null) {
  const panggilan = name.trim().split(" ")[0] || "Kak";
  return (
    `✔ "${title}" sudah kembali, ${panggilan}.\n` +
    `Beres bacanya?\n` +
    `1 = beres\n` +
    `2 (halaman) = belum, ex: 2 (50)` +
    (totalPages ? `\n(${totalPages} hlm)` : "")
  );
}

export function ackFinishText(title: string) {
  return `✅ "${title}" — beres dibaca. Mantap! Lanjut buku berikutnya 🌱`;
}

export function ackUnfinishedText(title: string, page?: number, totalPages?: number | null) {
  const sampai = page !== undefined ? `sampai hlm ${page}${totalPages ? `/${totalPages}` : ""}` : "belum selesai";
  return `👍 "${title}" ${sampai}. Lanjut kapan pun di menu Riwayat.`;
}

/**
 * Catat pertanyaan yang harus dikirim setelah buku dikembalikan.
 *
 * Baris dibuat dengan `sentAt = null` supaya request "balikin buku" tidak ikut
 * menunggu WAHA. Pengiriman dilakukan `deliverPendingPrompts()` yang dipanggil
 * scheduler dan bisa diulang kalau gagal.
 */
export async function queueAfterReturnPrompt(
  userId: string,
  bookId: string,
  loanId: string | null,
  now = new Date(),
) {
  return prisma.waPrompt.create({
    data: {
      userId,
      bookId,
      loanId,
      kind: "AFTER_RETURN",
      expiresAt: new Date(now.getTime() + PROMPT_TTL_MS),
    },
  });
}

export type DeliverResult = { sent: number; failed: number; skipped?: string };

/**
 * Kirim semua pertanyaan yang belum terkirim. Aman diulang (idempoten per baris).
 *
 * Menghormati jendela jam kirim yang SAMA dengan pengingat (08.00–20.00 WIB).
 * Tanpa ini, buku yang dikembalikan tengah malam akan membangunkan orangnya
 * dengan pertanyaan "beres bacanya?" jam 2 pagi.
 */
export async function deliverPendingPrompts(
  opts: { now?: Date; send?: SendText; limit?: number; ignoreWindow?: boolean } = {},
): Promise<DeliverResult> {
  const now = opts.now ?? new Date();
  const send = opts.send ?? wahaSendText;
  if (!opts.ignoreWindow) {
    const h = jakartaHour(now);
    if (h < SEND_FROM_HOUR) return { sent: 0, failed: 0, skipped: "belum jam 08.00 WIB" };
    if (h >= SEND_UNTIL_HOUR) return { sent: 0, failed: 0, skipped: "lewat jendela kirim (>= 20.00 WIB)" };
  }
  const due = await prisma.waPrompt.findMany({
    // Akun nonaktif (sudah keluar) jangan dikirimi pertanyaan "beres bacanya?".
    // Tanpa filter `user.active`, mengembalikan buku mereka lewat app akan
    // memicu WA tepat setelah admin menonaktifkan akunnya.
    where: { book: COMPANY_BOOKS, sentAt: null, answeredAt: null, expiresAt: { gt: now }, user: { active: true } },
    include: { user: true, book: true },
    orderBy: { createdAt: "asc" },
    take: opts.limit ?? 20,
  });
  const out: DeliverResult = { sent: 0, failed: 0 };
  for (const p of due) {
    try {
      await send(p.user.phone, afterReturnText(p.user.name, p.book.title, p.book.pages));
      // Klaim baris supaya tidak terkirim dobel kalau dua proses jalan bersamaan.
      await prisma.waPrompt.updateMany({
        where: { id: p.id, sentAt: null },
        data: { sentAt: new Date() },
      });
      out.sent++;
    } catch (e) {
      console.error("[wa-prompt] gagal kirim:", String((e as Error).message ?? e));
      out.failed++;
    }
  }
  return out;
}

export type PollResult = { checked: number; answered: number; replied: number };

/**
 * Jendela waktu untuk mencari pertanyaan yang mungkin belum tercatat di DB.
 *
 * Kejadian nyata (Nov 2026): WA pertanyaan dikirim manual lewat skrip, jadi
 * tidak ada baris `WaPrompt`. Bos membalas `2(100)` dan TIDAK ada reaksi apa
 * pun — poller hanya mencocokkan dengan baris DB yang memang tidak ada.
 * Sekarang balasan tetap ditangkap: pertanyaan terakhir yang dikirim ke nomor
 * itu dicocokkan dari Riwayat WA, bukan hanya dari tabel.
 */
export const ORPHAN_WINDOW_MS = 3 * 86400000;

/** Ambil judul buku dari teks pertanyaan yang kita kirim (untuk mencocokkan tanpa DB). */
export function bookTitleFromPrompt(text: string): string | null {
  // Format now: `✔ "Judul Buku" sudah kembali`. Ambil tanda kutip pertama —
  // teks konfirmasi tidak memuat kutipan judul, jadi tidak akan salah ambil.
  const m = String(text ?? "").match(/"([^"]{2,200})"/);
  return m ? m[1].trim() : null;
}

const seenKey = (userId: string) => `wa_seen:${userId}`;

/**
 * Baca balasan "1"/"2" dari WhatsApp.
 *
 * Kenapa polling, bukan webhook: sesi WAHA `tehayu` sudah punya webhook ke n8n
 * (`wa-order-extract`). Menambah webhook kedua berarti mengubah konfigurasi
 * sesi yang dipakai alur order gudang — risiko yang tidak perlu. Membaca pesan
 * per-chat lewat REST aman dan tidak menyentuh konfigurasi sesi.
 */
export async function pollPromptReplies(
  opts: { now?: Date; send?: SendText; fetchMessages?: typeof wahaFetchMessages } = {},
): Promise<PollResult> {
  const now = opts.now ?? new Date();
  const send = opts.send ?? wahaSendText;
  const fetchMessages = opts.fetchMessages ?? wahaFetchMessages;

  const pending = await prisma.waPrompt.findMany({
    where: { book: COMPANY_BOOKS, answeredAt: null, sentAt: { not: null }, expiresAt: { gt: now } },
    include: { user: true, book: true },
    orderBy: { sentAt: "asc" },
  });

  // Kandidat kedua: orang yang bukunya BARU dikembalikan. Pertanyaan mungkin
  // tidak punya baris DB (mis. terkirim manual), tapi balasannya tetap harus
  // tertangkap. Tanpa daftar ini, balasan seperti `2(100)` hilang diam-diam.
  const recentlyReturned = await prisma.loan.findMany({
    where: { book: COMPANY_BOOKS, returnedAt: { gte: new Date(now.getTime() - ORPHAN_WINDOW_MS) } },
    select: { userId: true, user: { select: { id: true, name: true, phone: true } } },
    distinct: ["userId"],
  });

  if (pending.length === 0 && recentlyReturned.length === 0) return { checked: 0, answered: 0, replied: 0 };

  type Pending = (typeof pending)[number];
  const byUser = new Map<string, Pending[]>();
  for (const p of pending) {
    const list = byUser.get(p.userId) ?? [];
    list.push(p);
    byUser.set(p.userId, list);
  }
  // Nomor HP untuk kandidat yang tidak punya baris prompt.
  const phoneOf = new Map<string, string>();
  for (const p of pending) phoneOf.set(p.userId, p.user.phone);
  for (const r of recentlyReturned) if (!phoneOf.has(r.userId)) phoneOf.set(r.userId, r.user.phone);
  for (const r of recentlyReturned) if (!byUser.has(r.userId)) byUser.set(r.userId, []);

  const out: PollResult = { checked: 0, answered: 0, replied: 0 };

  /**
   * Tangani balasan yang TIDAK punya pasangan `WaPrompt`.
   *
   * Mencari pertanyaan terakhir yang kita kirim ke nomor itu lewat Riwayat WA,
   * membaca judul bukunya, lalu mencocokkan dengan buku di rak. Ini yang
   * menyelamatkan balasan Bos pada kiriman manual — sebelumnya hilang diam-diam.
   */
  async function answerOrphan(userId: string, phone: string, body: string, tsMs: number): Promise<boolean> {
    const parsed = parseAnswer(body);
    if (!parsed) return false;
    let hist;
    try {
      hist = await fetchMessages(phone, tsMs - ORPHAN_WINDOW_MS);
    } catch {
      return false;
    }
    // Pertanyaan terakhir SEBELUM balasan ini.
    const question = hist
      .filter((m) => m.fromMe && m.timestamp * 1000 < tsMs && /Beres bacanya\?/i.test(m.body))
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (!question) return false;

    const title = bookTitleFromPrompt(question.body);
    if (!title) return false;
    const book = await prisma.book.findFirst({ where: { ...COMPANY_BOOKS, title }, select: { id: true } });
    if (!book) return false;

    if (parsed.answer === "1") await markFinished(userId, book.id, true, now);
    else if (parsed.page !== undefined) await saveProgress(userId, book.id, parsed.page, now);
    else await markFinished(userId, book.id, false, now);

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    try {
      await send(
        phone,
        parsed.answer === "1"
          ? ackFinishText(title)
          : ackUnfinishedText(title, parsed.page, null),
      );
      out.replied++;
    } catch (e) {
      console.error("[wa-prompt] gagal kirim konfirmasi orphan:", String((e as Error).message ?? e));
    }
    out.answered++;
    console.log(
      `[wa-prompt] balasan tanpa baris DB dicocokkan: ${user?.name ?? userId} · ${title} · ${body.trim().slice(0, 20)}`,
    );
    return true;
  }

  for (const [userId, prompts] of byUser) {
    const phone = phoneOf.get(userId);
    if (!phone) continue;
    out.checked++;

    const seen = await prisma.setting.findUnique({ where: { key: seenKey(userId) } });
    const seenTs = seen ? Number(seen.value) || 0 : 0;
    // Ambil riwayat cukup jauh ke belakang, lalu SETIAP pertanyaan disaring
    // sendiri-sendiri: balasan sah hanya yang datang SESUDAH pertanyaannya.
    // Ini yang mencegah "balasan hantu" — pesan lama dipakai menjawab
    // pertanyaan baru lalu mengirim konfirmasi yang tidak diminta.
    const sinceMs = now.getTime() - ORPHAN_WINDOW_MS;

    let messages;
    try {
      messages = await fetchMessages(phone, sinceMs);
    } catch (e) {
      console.error("[wa-prompt] gagal baca pesan:", String((e as Error).message ?? e));
      continue;
    }

    // Hanya pesan masuk (bukan yang kita kirim), urut lama -> baru.
    const incoming = messages
      .filter((m) => !m.fromMe)
      .sort((a, b) => a.timestamp - b.timestamp);

    let newestSeen = seenTs;
    for (const msg of incoming) {
      const tsMs = msg.timestamp * 1000;
      // Sudah pernah diproses pada siklus sebelumnya.
      if (tsMs <= seenTs) continue;
      newestSeen = Math.max(newestSeen, tsMs);

      const parsed = parseAnswer(msg.body);
      if (!parsed) continue;

      // Pertanyaan tertua yang MASIH terbuka DAN dikirim sebelum pesan ini.
      // `sentAt` wajib jadi batas bawah: balasan tidak boleh mendahului tanya.
      const target = prompts
        .filter((p) => !p.answeredAt && (p.sentAt as Date).getTime() <= tsMs)
        .sort((a, b) => (a.sentAt as Date).getTime() - (b.sentAt as Date).getTime())[0];

      if (!target) {
        // Tidak ada pertanyaan terbuka yang lebih tua dari pesan ini. Coba
        // cocokkan lewat Riwayat WA (kiriman manual / baris DB hilang).
        await answerOrphan(userId, phone, msg.body, tsMs);
        continue;
      }

      const claimed = await prisma.waPrompt.updateMany({
        where: { id: target.id, answeredAt: null },
        data: { answeredAt: new Date(), answer: parsed.answer, replyText: msg.body.slice(0, 200) },
      });
      if (claimed.count === 0) continue;
      target.answeredAt = new Date();

      if (parsed.answer === "1") {
        await markFinished(userId, target.bookId, true, now);
      } else if (parsed.page !== undefined) {
        // "2 (50)" → belum beres DAN simpan halaman 50 sekaligus, dalam satu
        // balasan WA. Ini yang membuat dashboard jujur: tidak masuk "selesai",
        // tapi progresnya tidak hilang.
        await saveProgress(userId, target.bookId, parsed.page, now);
      } else {
        // "2" polos → tetap tandai belum selesai tanpa mengubah halaman.
        await markFinished(userId, target.bookId, false, now);
      }
      out.answered++;

      try {
        await send(
          phone,
          parsed.answer === "1"
            ? ackFinishText(target.book.title)
            : ackUnfinishedText(target.book.title, parsed.page, target.book.pages),
        );
        out.replied++;
      } catch (e) {
        console.error("[wa-prompt] gagal kirim konfirmasi:", String((e as Error).message ?? e));
      }
    }

    if (newestSeen > seenTs) {
      await prisma.setting.upsert({
        where: { key: seenKey(userId) },
        create: { key: seenKey(userId), value: String(newestSeen) },
        update: { value: String(newestSeen) },
      });
    }
  }

  return out;
}

/** Berapa pertanyaan yang masih menggantung — untuk panel admin. */
export async function promptStats() {
  const [waiting, answeredFinish, answeredUnfinished] = await Promise.all([
    prisma.waPrompt.count({ where: { book: COMPANY_BOOKS, answeredAt: null } }),
    prisma.waPrompt.count({ where: { answer: "1" } }),
    prisma.waPrompt.count({ where: { answer: "2" } }),
  ]);
  return { waiting, answeredFinish, answeredUnfinished };
}
