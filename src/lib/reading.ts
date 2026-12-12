import { visibleBooks, canSeeBook, COMPANY_BOOKS, type BookViewer } from "./book-access";
import { prisma } from "./db";
import { AppError } from "./errors";
import { MAX_ACTIVE_LOANS, effectiveStatus } from "./loan-status";
import { addDays, dateFromKey, jakartaKey, keyFromDbDate, computeDueDate } from "./dates";
import { getLoanWorkingDays } from "./settings";
import { displayPhone } from "./phone";
import { USER_AKTIF } from "./users";
import type { ReadingStatus } from "../generated/prisma/client";
import type { PrismaClient, Prisma } from "../generated/prisma/client";

/** Berapa kali satu pinjaman boleh diperpanjang. */
export const RENEW_LIMIT = 2;

export type ProgressView = {
  bookId: string;
  lastPage: number;
  totalPages: number | null;
  percent: number;
  status: ReadingStatus;
  finishedAt: Date | null;
  readingSince: Date | null;
};

const pct = (last: number, total: number | null) =>
  total && total > 0 ? Math.max(0, Math.min(100, Math.round((last / total) * 100))) : 0;

export function toProgressView(p: {
  bookId: string;
  lastPage: number;
  totalPages: number | null;
  status: ReadingStatus;
  finishedAt: Date | null;
  readingSince?: Date | null;
}): ProgressView {
  return { ...p, readingSince: p.readingSince ?? null, percent: pct(p.lastPage, p.totalPages) };
}

/**
 * Boleh lihat judul buku ini? Ikut mempertimbangkan izin berbagi (`BookAccess`)
 * supaya buku yang dibagikan tidak tersamar jadi "Buku pribadi".
 */
const bolehLihat = (b: { ownerId: string | null; access?: { userId: string }[] }, viewer?: BookViewer) =>
  canSeeBook(b.ownerId, viewer, (b.access ?? []).map((a) => a.userId));

/** Semua progres bacaan satu orang, diindeks per bookId. */
export async function progressMap(userId: string) {
  const rows = await prisma.readingProgress.findMany({ where: { userId, book: visibleBooks({ id: userId }) } });
  const map = new Map<string, ProgressView>();
  for (const r of rows) map.set(r.bookId, toProgressView(r));
  return map;
}

/**
 * Hasil pencatatan log harian.
 *
 * `added` = halaman yang BENAR-BENAR dibaca hari ini untuk satu (orang, buku).
 * Rumus: `after` − `before`. Kalau orang memperbaiki angkanya ke bawah (mis.
 * salah ketik 150 padahal baru 15), delta negatif — sengaja dicatat 0, karena
 * "membetulkan angka" bukan "membaca 135 halaman mundur". Total halaman harian
 * jadi tidak pernah negatif.
 */
export type ReadingLogDelta = {
  /** Halaman yang ditambahkan ke log hari ini. */
  added: number;
  /** Posisi sebelum update (0 kalau belum pernah mencatat). */
  before: number;
  /** Posisi sesudah update. */
  after: number;
};

/**
 * Catat kemajuan bacaan ke log HARIAN.
 *
 * Dipanggil dari `saveProgress` setiap kali halaman berubah, jadi anggota TIDAK
 * perlu mengetik apa pun tambahan — cukup isi "halaman terakhir" seperti
 * biasanya. Satu baris per (orang, buku, tanggal); dibaca berkali-kali dalam
 * satu hari akan MENUMLAH delta-nya, bukan menimpa.
 *
 * Contoh: Budi isi 20 → log 20 halaman. Siang isi 45 → log jadi 45 (20+25).
 * Bukan 45+45, dan bukan cuma 25 — total hari itu memang 45 halaman.
 */
export async function recordReading(
  userId: string,
  bookId: string,
  before: number,
  after: number,
  now = new Date(),
  client: PrismaClient | Prisma.TransactionClient = prisma,
): Promise<ReadingLogDelta> {
  // Posisi halaman tidak pernah turun, jadi delta negatif = orangnya
  // membetulkan angka. Itu bukan "membaca mundur"; catat 0.
  const added = Math.max(0, after - before);
  // Tidak ada kemajuan (angka sama / dikoreksi turun) = jangan sentuh log.
  // Kalau orang baru pertama kali mencatat dan langsung isi halaman 0, juga
  // tidak perlu baris kosong di database.
  const dayKey = jakartaKey(now);
  if (added <= 0) {
    // Tanpa kemajuan JANGAN bikin baris baru — dulu lahir baris "0 halaman"
    // yang tampil di ranking sebagai "📖 Judul — 0 hlm". Kalau hari ini sudah
    // ada barisnya, cukup posisi terakhirnya yang dibetulkan.
    await client.readingLog.updateMany({ where: { userId, bookId, dayKey }, data: { lastPage: after } });
    return { added: 0, before, after };
  }

  await client.readingLog.upsert({
    where: { userId_bookId_dayKey: { userId, bookId, dayKey } },
    create: { userId, bookId, dayKey, pagesRead: added, lastPage: after },
    update: {
      pagesRead: { increment: added },
      // `lastPage` di log = posisi TERBARU hari itu, bukan penjumlahan.
      lastPage: after,
    },
  });
  return { added, before, after };
}

 /**
  * Rekap baca HARI INI untuk seluruh karyawan — inilah yang tampil di dashboard
  * admin sebagai jawaban "si A hari ini baca berapa halaman dan bukunya apa".
  *
  * Semua anggota ikut muncul, termasuk yang 0 halaman: justru itu intinya, Bos
  * mau lihat siapa yang belum baca. `status` tiga warna:
  * - `SUDAH`    : ada halaman tercatat hari ini
  * - `BELUM`    : belum ada catatan sama sekali hari ini
  */
 export type TodayReader = {
   userId: string;
   name: string;
   phone: string;
   totalPages: number;
   books: { bookId: string; title: string; author: string; pagesRead: number; lastPage: number; totalPages: number | null }[];
   status: "SUDAH" | "BELUM";
 };

 export async function getTodayReading(now = new Date(), viewer?: BookViewer) {
   const dayKey = jakartaKey(now);
   const [users, logs] = await Promise.all([
     prisma.user.findMany({ where: USER_AKTIF, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" } }),
     prisma.readingLog.findMany({
       where: { dayKey },
       include: { book: { select: { id: true, title: true, author: true, pages: true, ownerId: true } } },
       orderBy: { pagesRead: "desc" },
     }),
   ]);

   const byUser = new Map<string, TodayReader>();
   for (const u of users) {
     byUser.set(u.id, {
       userId: u.id,
       name: u.name.trim() || displayPhone(u.phone),
       phone: u.phone,
       totalPages: 0,
       books: [],
       status: "BELUM",
     });
   }
   for (const l of logs) {
     const row = byUser.get(l.userId);
     if (!row) continue; // log milik user yang sudah dihapus
     if (l.pagesRead <= 0) continue; // baris lama "cuma membetulkan angka", bukan membaca
     row.books.push({
       bookId: l.bookId,
       title: bolehLihat(l.book, viewer) ? l.book.title : "Buku pribadi",
       author: bolehLihat(l.book, viewer) ? l.book.author : "",
       pagesRead: l.pagesRead,
       lastPage: l.lastPage,
       totalPages: l.book.pages,
     });
     row.totalPages += l.pagesRead;
     if (l.pagesRead > 0) row.status = "SUDAH";
   }

   const readers = [...byUser.values()].sort((a, b) => {
     // Yang sudah baca di atas, lalu halaman terbanyak, lalu nama A-Z.
     if (a.status !== b.status) return a.status === "SUDAH" ? -1 : 1;
     if (b.totalPages !== a.totalPages) return b.totalPages - a.totalPages;
     return a.name.localeCompare(b.name);
   });

   return {
     dayKey,
     readers,
     sudah: readers.filter((r) => r.status === "SUDAH").length,
     belum: readers.filter((r) => r.status === "BELUM").length,
     totalHalaman: readers.reduce((s, r) => s + r.totalPages, 0),
   };
 }

 /**
  * Riwayat harian satu orang untuk N hari terakhir (default 7) — dipakai di
  * halaman detail supaya admin bisa lihat pola "rajin di awal minggu, hilang
  * di akhir minggu".
  */
 export async function getReadingHistory(userId: string, days = 7, now = new Date(), viewer?: BookViewer) {
   const today = jakartaKey(now);
   const keys: string[] = [];
   for (let i = days - 1; i >= 0; i--) keys.push(addDays(today, -i));
   const logs = await prisma.readingLog.findMany({
     where: { userId, dayKey: { in: keys } },
     include: { book: { select: { title: true, ownerId: true, access: { select: { userId: true } } } } },
   });
   return keys.map((key) => {
     const rows = logs.filter((l) => l.dayKey === key);
     return {
       dayKey: key,
       pages: rows.reduce((s, r) => s + r.pagesRead, 0),
       books: rows.map((r) => ({ title: bolehLihat(r.book, viewer) ? r.book.title : "Buku pribadi", pagesRead: r.pagesRead })),
     };
   });
 }

/** Satu hari dalam riwayat update halaman seseorang. */
export type PageHistoryDay = {
  dayKey: string;
  pages: number;
  books: { bookId: string; title: string; pagesRead: number; lastPage: number; totalPages: number | null }[];
};

/** Berapa hari ke belakang riwayat update halaman di Dasbor admin. */
export const PAGE_HISTORY_DAYS = 60;

/**
 * Riwayat update halaman SEMUA orang, dikelompokkan per orang lalu per hari
 * (terbaru di atas) — untuk Dasbor admin tab "Per orang". Bos: *"riwayat
 * update perhalaman tiap orang khusus admin"*.
 *
 * Sumbernya log harian (`ReadingLog`), jadi satu baris = satu buku pada satu
 * hari: berapa halaman dibaca hari itu dan sampai halaman berapa. Beberapa
 * kali update dalam sehari sudah tergabung di situ (jam per update memang
 * tidak disimpan). Baris "cuma membetulkan angka" (0 halaman) dilewati.
 */
export async function getPageHistoryByUser(viewer: BookViewer, now = new Date(), days = PAGE_HISTORY_DAYS) {
  const since = addDays(jakartaKey(now), -(days - 1));
  const logs = await prisma.readingLog.findMany({
    where: { dayKey: { gte: since }, pagesRead: { gt: 0 } },
    select: {
      userId: true,
      bookId: true,
      dayKey: true,
      pagesRead: true,
      lastPage: true,
      book: { select: { title: true, pages: true, ownerId: true, access: { select: { userId: true } } } },
    },
    orderBy: [{ dayKey: "desc" }, { pagesRead: "desc" }],
  });

  const byUser = new Map<string, PageHistoryDay[]>();
  for (const l of logs) {
    const list = byUser.get(l.userId) ?? [];
    if (!byUser.has(l.userId)) byUser.set(l.userId, list);
    let day = list[list.length - 1];
    if (!day || day.dayKey !== l.dayKey) {
      day = { dayKey: l.dayKey, pages: 0, books: [] };
      list.push(day);
    }
    day.pages += l.pagesRead;
    day.books.push({
      bookId: l.bookId,
      title: bolehLihat(l.book, viewer) ? l.book.title : "Buku pribadi",
      pagesRead: l.pagesRead,
      lastPage: l.lastPage,
      totalPages: l.book.pages,
    });
  }
  return byUser;
}

// Hak mencatat mengikuti pemilik, bahkan untuk admin. Kunci juga menjaga delta saat dua tab menyimpan bersamaan.
async function bookForProgress(tx: Prisma.TransactionClient, userId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${id} FOR UPDATE`;
  const book = await tx.book.findUnique({ where: { ...visibleBooks({ id: userId }), id }, select: { pages: true } });
  if (!book) throw new AppError("BOOK_NOT_FOUND", "Buku tidak ditemukan", 404);
  return book;
}

 /**
  * Simpan halaman terakhir yang dibaca.
  *
  * `lastPage` di-clamp ke 0..totalHalaman supaya angka salah ketik (mis. 9999)
  * tidak membuat progres mustahil.
  *
  * Kalau jumlah halaman buku diketahui, STATUS MENGIKUTI ANGKA HALAMAN: sampai
  * halaman terakhir = SELESAI (orang tidak perlu klik dua kali), kurang dari
  * itu = belum tuntas. Bos: "selesai baca = sesuai jumlah halaman bukunya" —
  * jadi tidak boleh ada "✓ Selesai" yang berhenti di halaman 150 dari 300.
  * Buku tanpa jumlah halaman tidak bisa ditebak dari angka, statusnya dibiarkan.
  *
  * Setiap panggilan juga mencatat SELISIH halaman ke log harian. Bos: karyawan
  * cukup mencatat "hari ini sampai halaman sekian", besok "sampai halaman
  * sekian" — sistem yang menghitung sendiri berapa halaman yang dibaca hari itu.
  * Jadi tidak ada input ganda: satu angka, dua kegunaan (posisi + rekap harian).
  */
 export async function saveProgress(userId: string, bookId: string, lastPage: number, now = new Date()) {
   const saved = await prisma.$transaction(async (tx) => {
     const book = await bookForProgress(tx, userId, bookId);
     const total = book.pages ?? null;
     const page = Number.isFinite(lastPage) ? Math.max(0, Math.trunc(lastPage)) : 0;
     const clamped = total ? Math.min(page, total) : page;
     // null = jumlah halaman tidak diketahui → status tidak disentuh.
     const done = total ? clamped >= total : null;

     const before = await tx.readingProgress.findUnique({
       where: { userId_bookId: { userId, bookId } },
       select: { lastPage: true, status: true },
     });
     const wasDone = before?.status === "SELESAI";

     const row = await tx.readingProgress.upsert({
       where: { userId_bookId: { userId, bookId } },
       create: {
         userId,
         bookId,
         lastPage: clamped,
         totalPages: total,
         status: done ? "SELESAI" : "SEDANG_DIBACA",
         finishedAt: done ? now : null,
       },
       update: {
         lastPage: clamped,
         totalPages: total,
         ...(done === true
           ? // Sudah selesai sebelumnya → tanggal selesainya JANGAN digeser
             // hanya karena angkanya disimpan ulang.
             { status: "SELESAI" as const, readingSince: null, ...(wasDone ? {} : { finishedAt: now }) }
           : done === false
             ? { status: "SEDANG_DIBACA" as const, finishedAt: null }
             : {}),
       },
     });

     const delta = await recordReading(userId, bookId, before?.lastPage ?? 0, clamped, now, tx);
     return { row, delta };
   });

   return saved.row;
 }

/**
 * Tandai beres baca (atau batalkan kalau `done = false`).
 *
 * Beres baca = halaman terakhir DILOMPATKAN ke jumlah halaman buku, dan sisa
 * halaman yang dilompati ikut masuk log harian. Tanpa itu, orang yang klik
 * "Beres baca" dari halaman 100/300 tidak tercatat membaca 200 halaman hari itu.
 */
export async function markFinished(userId: string, bookId: string, done = true, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    const book = await bookForProgress(tx, userId, bookId);
    const before = await tx.readingProgress.findUnique({
      where: { userId_bookId: { userId, bookId } },
      select: { lastPage: true, status: true },
    });
    const row = await tx.readingProgress.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: {
        userId,
        bookId,
        lastPage: done && book.pages ? book.pages : 0,
        totalPages: book.pages ?? null,
        status: done ? "SELESAI" : "SEDANG_DIBACA",
        finishedAt: done ? now : null,
      },
      update: done
        ? {
            status: "SELESAI",
            readingSince: null,
            // Diklik ulang saat sudah selesai → tanggal selesai tetap.
            ...(before?.status === "SELESAI" ? {} : { finishedAt: now }),
            totalPages: book.pages ?? null,
            ...(book.pages ? { lastPage: book.pages } : {}),
          }
        : { status: "SEDANG_DIBACA", finishedAt: null },
    });
    const from = before?.lastPage ?? 0;
    if (done && book.pages && book.pages > from) await recordReading(userId, bookId, from, book.pages, now, tx);
    return row;
  });
}

/**
 * Tandai "Sedang baca" di kantor — buku tetap berada di rak (tidak dibawa pulang).
 *
 * Berbeda dari `borrowBook`:
 *  - TIDAK mengurangi stok rak dan TIDAK memakai slot pinjam (maks 2 buku bawa pulang).
 *  - TIDAK punya jatuh tempo dan TIDAK memicu pengingat WA keterlambatan.
 *  - Tanggal mulai (`readingSince`) dicatat dan ditampilkan agar terlihat sejak kapan dibaca.
 *  - Tetap butuh minimal 1 eksemplar ada di rak saat mulai (kalau semua sedang dibawa pulang,
 *    fisik bukunya memang sedang tidak ada di rak).
 */
export async function startReading(userId: string, bookId: string, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${bookId} FOR UPDATE`;
    const book = await tx.book.findUnique({ where: { id: bookId }, include: { access: { select: { userId: true } } } });
    if (!book || !bolehLihat(book, { id: userId })) {
      throw new AppError("BOOK_NOT_FOUND", "Buku tidak ditemukan", 404);
    }
    if (book.ownerId) {
      throw new AppError("PRIVATE_BOOK", "Buku pribadi langsung muncul di daftar buku pribadimu.", 409);
    }
    if (book.archivedAt) {
      throw new AppError("ARCHIVED", "Buku ini sudah diarsipkan dan tidak ada di rak.", 409);
    }
    const myActiveLoan = await tx.loan.count({ where: { userId, bookId, returnedAt: null } });
    if (myActiveLoan > 0) {
      throw new AppError("ALREADY_BORROWED", "Kamu sedang meminjam buku ini dibawa pulang.", 409);
    }
    const existing = await tx.readingProgress.findUnique({ where: { userId_bookId: { userId, bookId } } });
    if (existing?.readingSince) {
      return existing;
    }
    const taken = await tx.loan.count({ where: { bookId, returnedAt: null } });
    if (taken >= book.stock) {
      throw new AppError("NO_STOCK", "Semua eksemplar buku ini sedang dipinjam dibawa pulang, belum ada di rak.", 409);
    }
    return tx.readingProgress.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: {
        userId,
        bookId,
        lastPage: 0,
        totalPages: book.pages ?? null,
        status: "SEDANG_DIBACA",
        finishedAt: null,
        readingSince: now,
      },
      update: {
        readingSince: now,
        status: "SEDANG_DIBACA",
        finishedAt: null,
        totalPages: book.pages ?? null,
      },
    });
  });
}

/** Lepas buku dari daftar "Sedang baca" di kantor tanpa menghapus progres halaman yang sudah dicatat. */
export async function stopReading(userId: string, bookId: string) {
  const existing = await prisma.readingProgress.findUnique({ where: { userId_bookId: { userId, bookId } } });
  if (!existing) return null;
  if (!existing.readingSince) return existing;
  return prisma.readingProgress.update({
    where: { userId_bookId: { userId, bookId } },
    data: { readingSince: null },
  });
}

/**
 * Perpanjang masa pinjam.
 *
 * Aturan yang dipilih Bos: **tidak perlu mengembalikan buku dulu**. Selama
 * batas perpanjangan belum habis dan bukunya tidak diantre orang lain,
 * jatuh tempo digeser. Kalau ada yang mengantre, perpanjangan ditolak —
 * adil untuk yang menunggu, dan pesannya menjelaskan jalan keluarnya.
 *
 * Satu perpanjangan = tambah sebanyak lama pinjam yang sedang berlaku
 * (setting admin), bukan angka tetap — supaya kalau kebijakan berubah jadi
 * 7 hari, perpanjangan pun ikut 7 hari.
 */
export async function renewLoan(loanId: string, userId: string, now = new Date()) {
  const renewDays = await getLoanWorkingDays();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Loan" WHERE id = ${loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({ where: { id: loanId }, include: { book: true } });
    if (!loan) throw new AppError("NOT_FOUND", "Peminjaman tidak ditemukan", 404);
    if (loan.userId !== userId) throw new AppError("FORBIDDEN", "Ini bukan pinjamanmu", 403);
    if (loan.returnedAt) throw new AppError("ALREADY_RETURNED", "Buku ini sudah dikembalikan.", 409);
    if (loan.renewCount >= RENEW_LIMIT)
      throw new AppError(
        "RENEW_LIMIT",
        `Sudah ${RENEW_LIMIT}× diperpanjang. Balikin dulu ya, nanti bisa pinjam lagi.`,
        409,
      );

    // Antrean: siapa pun yang menunggu buku ini (pinjaman aktif orang lain).
    const waiting = await tx.loan.count({ where: { bookId: loan.bookId, returnedAt: null, id: { not: loan.id } } });
    if (waiting >= loan.book.stock)
      throw new AppError(
        "ON_HOLD",
        "Buku ini sedang diantre orang lain, jadi tidak bisa diperpanjang. Balikin dulu ya.",
        409,
      );

    // Geser dari jatuh tempo LAMA (bukan dari hari ini) supaya perpanjangan
    // yang dilakukan lebih awal tidak menghanguskan sisa harinya.
    const oldDue = keyFromDbDate(loan.dueDate);
    const from = oldDue > jakartaKey(now) ? oldDue : jakartaKey(now);
    const newDue = computeDueDate(from, renewDays);
    const updated = await tx.loan.update({
      where: { id: loan.id },
      data: { dueDate: dateFromKey(newDue), renewCount: { increment: 1 }, status: "DIPINJAM" },
      include: { book: true },
    });
    return { loan: updated, oldDue, newDue, remaining: RENEW_LIMIT - updated.renewCount };
  });
}

export type MyBook = {
  loanId: string;
  bookId: string;
  title: string;
  author: string;
  pages: number | null;
  dueKey: string;
  status: ReturnType<typeof effectiveStatus>;
  renewCount: number;
  renewLeft: number;
  canRenew: boolean;
  progress: ProgressView | null;
};

export type OfficeReadingBook = {
  bookId: string;
  title: string;
  author: string;
  pages: number | null;
  category: string;
  coverUrl: string;
  readingSince: Date;
  sinceKey: string;
  progress: ProgressView;
};

/**
 * Riwayat bacaan satu orang: buku yang sedang dibaca di kantor, sedang dipinjam,
 * dan yang pernah selesai / dikembalikan.
 *
 * Dikelompokkan per BUKU (bukan per transaksi) supaya "Buku A dipinjam 3×"
 * tetap satu baris dengan progres terakhir — itulah yang dipakai untuk
 * melanjutkan bacaan.
 */
export async function myHistory(userId: string, now = new Date()) {
  const [loans, progresses] = await Promise.all([
    prisma.loan.findMany({
      where: { userId, book: COMPANY_BOOKS },
      include: { book: true },
      orderBy: { borrowedAt: "desc" },
    }),
    prisma.readingProgress.findMany({
      where: { userId, book: COMPANY_BOOKS },
      include: { book: true },
    }),
  ]);
  const prog = new Map(progresses.map((p) => [p.bookId, toProgressView(p)]));

  const active = loans.filter((l) => !l.returnedAt);
  const activeBookIds = new Set(active.map((l) => l.bookId));

  const reading: MyBook[] = active.map((l) => ({
    loanId: l.id,
    bookId: l.bookId,
    title: l.book.title,
    author: l.book.author,
    pages: l.book.pages,
    dueKey: keyFromDbDate(l.dueDate),
    status: effectiveStatus(l, now),
    renewCount: l.renewCount,
    renewLeft: Math.max(0, RENEW_LIMIT - l.renewCount),
    canRenew: l.renewCount < RENEW_LIMIT,
    progress: prog.get(l.bookId) ?? null,
  }));

  const officeReading: OfficeReadingBook[] = progresses
    .filter((p) => p.readingSince && !activeBookIds.has(p.bookId) && !p.book.archivedAt)
    .map((p) => ({
      bookId: p.bookId,
      title: p.book.title,
      author: p.book.author,
      pages: p.book.pages,
      category: p.book.category,
      coverUrl: p.book.coverUrl,
      readingSince: p.readingSince!,
      sinceKey: jakartaKey(p.readingSince!),
      progress: toProgressView(p),
    }))
    .sort((a, b) => b.readingSince.getTime() - a.readingSince.getTime());

  // Buku yang pernah dibaca selesai: gabungkan per bookId, ambil yang terakhir.
  // `lastLoanId` penting: bukti pengembalian menempel ke PEMINJAMAN, sedangkan
  // daftar ini dikelompokkan per BUKU. Tanpa ini UI tidak tahu bukti mana yang
  // dibuka saat buku yang sama pernah dipinjam berkali-kali.
  const finishedMap = new Map<
    string,
    { bookId: string; title: string; author: string; pages: number | null; lastReturnedAt: Date | null; lastLoanId: string; times: number }
  >();
  for (const l of loans) {
    if (l.returnedAt) {
      const cur = finishedMap.get(l.bookId);
      if (!cur) {
        finishedMap.set(l.bookId, {
          bookId: l.bookId,
          title: l.book.title,
          author: l.book.author,
          pages: l.book.pages,
          lastReturnedAt: l.returnedAt,
          lastLoanId: l.id,
          times: 1,
        });
      } else if (cur.lastReturnedAt && l.returnedAt > cur.lastReturnedAt) {
        cur.lastReturnedAt = l.returnedAt;
        cur.lastLoanId = l.id;
        cur.times += 1;
      } else {
        cur.times += 1;
      }
    }
  }

  const returned = [...finishedMap.values()]
    .filter((b) => !activeBookIds.has(b.bookId))
    .map((b) => ({ ...b, progress: prog.get(b.bookId) ?? null }))
    .sort((a, b) => (b.lastReturnedAt?.getTime() ?? 0) - (a.lastReturnedAt?.getTime() ?? 0));

  const loanBookIds = new Set([...activeBookIds, ...finishedMap.keys()]);
  const officeFinished = progresses
    .filter((p) => p.status === "SELESAI" && !loanBookIds.has(p.bookId))
    .map((p) => ({
      bookId: p.bookId,
      title: p.book.title,
      author: p.book.author,
      pages: p.book.pages,
      finishedAt: p.finishedAt,
      progress: toProgressView(p),
    }))
    .sort((a, b) => (b.finishedAt?.getTime() ?? 0) - (a.finishedAt?.getTime() ?? 0));

  return { reading, officeReading, returned, officeFinished, slots: MAX_ACTIVE_LOANS };
}

/** Buku yang sedang dipinjam ORANG LAIN (untuk tahu apakah boleh diperpanjang). */
export async function otherBorrowers(bookIds: string[], userId: string) {
  if (bookIds.length === 0) return new Map<string, number>();
  const rows = await prisma.loan.groupBy({
    by: ["bookId"],
    where: { bookId: { in: bookIds }, returnedAt: null, userId: { not: userId } },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.bookId, r._count._all]));
}

/** Daftar tanggal untuk menampilkan "N hari lagi" tanpa math tanggal di UI. */
export const daysFromToday = (key: string, todayKey = jakartaKey(new Date())) => {
  const diff = Math.round(
    (new Date(key + "T00:00:00Z").getTime() - new Date(todayKey + "T00:00:00Z").getTime()) / 86400000,
  );
  return diff;
};

export { addDays };
