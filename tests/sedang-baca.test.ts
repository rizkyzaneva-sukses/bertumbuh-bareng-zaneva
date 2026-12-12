import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { borrowBook, moveLoanToReading } from "@/lib/loans";
import { markFinished, myHistory, saveProgress, startReading, stopReading } from "@/lib/reading";
import { getDashboard } from "@/lib/stats";
import { setArchived } from "@/lib/archive";
import { runReminderJob } from "@/lib/reminders";
import { resetDb } from "./helpers";

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDb();
});

async function seedPair() {
  const sinta = await prisma.user.create({ data: { name: "Sinta", phone: "6281111111111", passwordHash: "x" } });
  const budi = await prisma.user.create({ data: { name: "Budi", phone: "6282222222222", passwordHash: "x" } });
  const b1 = await prisma.book.create({ data: { title: "Atomic Habits", author: "James Clear", pages: 320, stock: 1 } });
  const b2 = await prisma.book.create({ data: { title: "Deep Work", author: "Cal Newport", pages: 200, stock: 1 } });
  const b3 = await prisma.book.create({ data: { title: "Essentialism", author: "Greg McKeown", pages: 250, stock: 1 } });
  return { sinta, budi, b1, b2, b3 };
}

describe("sedang baca di kantor (buku tetap di rak, tanpa batas waktu)", () => {
  it("tidak mengurangi stok, tidak makan slot pinjam, dan mencatat tanggal mulai", async () => {
    const { sinta, budi, b1, b2, b3 } = await seedPair();
    const t1 = new Date("2026-12-01T03:00:00Z"); // 10:00 WIB
    const t2 = new Date("2026-12-04T03:00:00Z");

    // Sinta mulai baca 3 buku di kantor sekaligus (lebih dari batas pinjam 2 buku)
    const r1 = await startReading(sinta.id, b1.id, t1);
    await startReading(sinta.id, b2.id, t1);
    await startReading(sinta.id, b3.id, t2);
    expect(r1.readingSince?.toISOString()).toBe(t1.toISOString());

    // Idempoten: memanggil startReading lagi tidak menggeser tanggal mulai
    const again = await startReading(sinta.id, b1.id, t2);
    expect(again.readingSince?.toISOString()).toBe(t1.toISOString());

    // Tidak membuat Loan sama sekali & stok rak tetap 1/1
    expect(await prisma.loan.count()).toBe(0);

    // Budi juga bisa sedang baca buku yang sama bersamaan (stok 1)
    await startReading(budi.id, b1.id, t2);

    const dash = await getDashboard(t2);
    const statB1 = dash.perBook.find((x) => x.id === b1.id)!;
    expect(statB1.available).toBe(1);
    expect(statB1.readingNow).toHaveLength(0);
    expect(statB1.officeReaders.map((r) => [r.name, r.sinceKey])).toEqual([
      ["Sinta", "2026-12-01"],
      ["Budi", "2026-12-04"],
    ]);

    // Sinta tetap bisa meminjam 2 buku lain bawa pulang (slot pinjam masih 0/2)
    const h = await myHistory(sinta.id, t2);
    expect(h.reading).toHaveLength(0);
    expect(h.officeReading).toHaveLength(3);
    expect(h.officeReading.find((x) => x.bookId === b1.id)?.sinceKey).toBe("2026-12-01");

    // Tidak ada pengingat WA keterlambatan walau sudah 30 hari dibaca di kantor
    const sent: string[] = [];
    const job = await runReminderJob({
      now: new Date("2027-01-05T03:00:00Z"),
      ignoreWindow: true,
      send: async (p) => { sent.push(p); },
      sleep: async () => {},
    });
    expect(job.markedLate).toBe(0);
    expect(job.sent).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("ditolak jika semua eksemplar sedang dipinjam bawa pulang, diarsipkan, pribadi, atau sudah dipinjam sendiri", async () => {
    const { sinta, budi, b1, b2 } = await seedPair();
    await borrowBook(budi.id, b1.id);

    // Buku stok 1 sedang dibawa pulang Budi -> tidak ada di rak
    await expect(startReading(sinta.id, b1.id)).rejects.toMatchObject({ code: "NO_STOCK" });
    // Budi sendiri yang sedang pinjam -> ALREADY_BORROWED
    await expect(startReading(budi.id, b1.id)).rejects.toMatchObject({ code: "ALREADY_BORROWED" });

    // Buku arsip -> ARCHIVED
    await setArchived(b2.id, true);
    await expect(startReading(sinta.id, b2.id)).rejects.toMatchObject({ code: "ARCHIVED" });

    // Buku pribadi -> PRIVATE_BOOK
    const priv = await prisma.book.create({ data: { title: "Buku Pribadi", author: "Sinta", ownerId: sinta.id } });
    await expect(startReading(sinta.id, priv.id)).rejects.toMatchObject({ code: "PRIVATE_BOOK" });
  });

  it("berhenti baca melepas status aktif tanpa menghapus progres halaman; beres baca atau pinjam otomatis membersihkan readingSince", async () => {
    const { sinta, b1, b2 } = await seedPair();
    const t1 = new Date("2026-12-02T03:00:00Z");

    await startReading(sinta.id, b1.id, t1);
    await saveProgress(sinta.id, b1.id, 60, t1);
    await stopReading(sinta.id, b1.id);

    const afterStop = await prisma.readingProgress.findUniqueOrThrow({ where: { userId_bookId: { userId: sinta.id, bookId: b1.id } } });
    expect(afterStop.readingSince).toBeNull();
    expect(afterStop.lastPage).toBe(60);

    // Lanjut lagi: readingSince terisi baru, halaman tetap 60
    const t2 = new Date("2026-12-04T03:00:00Z");
    await startReading(sinta.id, b1.id, t2);
    const resumed = await prisma.readingProgress.findUniqueOrThrow({ where: { userId_bookId: { userId: sinta.id, bookId: b1.id } } });
    expect(resumed.readingSince?.toISOString()).toBe(t2.toISOString());
    expect(resumed.lastPage).toBe(60);

    // Pindah jadi pinjam bawa pulang -> readingSince otomatis null, progres tetap 60, tidak dobel
    await borrowBook(sinta.id, b1.id, t2);
    const afterBorrow = await prisma.readingProgress.findUniqueOrThrow({ where: { userId_bookId: { userId: sinta.id, bookId: b1.id } } });
    expect(afterBorrow.readingSince).toBeNull();
    expect(afterBorrow.lastPage).toBe(60);

    // Selesai baca langsung di kantor (tanpa pernah pinjam) -> masuk officeFinished & selesai di dashboard
    await startReading(sinta.id, b2.id, t1);
    await markFinished(sinta.id, b2.id, true, t2);
    const afterDone = await prisma.readingProgress.findUniqueOrThrow({ where: { userId_bookId: { userId: sinta.id, bookId: b2.id } } });
    expect(afterDone.readingSince).toBeNull();
    expect(afterDone.status).toBe("SELESAI");

    const h = await myHistory(sinta.id, t2);
    expect(h.officeReading).toHaveLength(0);
    expect(h.officeFinished.map((x) => x.bookId)).toEqual([b2.id]);
  });

  it("ubah status dari pinjam menjadi sedang baca: stok balik, slot bebas, progres & tanggal mulai terjaga, tanpa WA prompt", async () => {
    const { sinta, b1, b2 } = await seedPair();
    const tBorrow = new Date("2026-12-01T03:00:00Z");
    const tMove = new Date("2026-12-04T03:00:00Z");

    const loan = await borrowBook(sinta.id, b1.id, tBorrow);
    await saveProgress(sinta.id, b1.id, 75, tBorrow);

    const moved = await moveLoanToReading(loan.id, "USER", tMove);
    expect(moved.loan.returnedAt?.toISOString()).toBe(tMove.toISOString());
    expect(moved.loan.status).toBe("DIKEMBALIKAN");
    expect(moved.progress.readingSince?.toISOString()).toBe(tBorrow.toISOString());
    expect(moved.progress.lastPage).toBe(75);
    expect(moved.progress.status).toBe("SEDANG_DIBACA");

    // Tidak ada pertanyaan WA "beres bacanya?" yang diantrekan
    expect(await prisma.waPrompt.count({ where: { userId: sinta.id, bookId: b1.id } })).toBe(0);

    // Stok rak langsung tersedia lagi & pindah mulus ke officeReading
    const h = await myHistory(sinta.id, tMove);
    expect(h.reading).toHaveLength(0);
    expect(h.officeReading.map((x) => x.bookId)).toEqual([b1.id]);
    expect(h.officeReading[0].sinceKey).toBe("2026-12-01");

    const dash = await getDashboard(tMove);
    const statB1 = dash.perBook.find((x) => x.id === b1.id)!;
    expect(statB1.available).toBe(1);
    expect(statB1.readingNow).toHaveLength(0);
    expect(statB1.officeReaders.map((r) => [r.name, r.sinceKey])).toEqual([["Sinta", "2026-12-01"]]);

    // Memindahkan lagi pinjaman yang sudah selesai ditolak
    await expect(moveLoanToReading(loan.id, "USER", tMove)).rejects.toMatchObject({ code: "ALREADY_RETURNED" });

    // Buku yang diarsipkan: pinjamannya sudah otomatis dikembalikan, jadi tidak bisa dipindah lagi
    const loan2 = await borrowBook(sinta.id, b2.id, tBorrow);
    await setArchived(b2.id, true);
    await expect(moveLoanToReading(loan2.id, "ADMIN", tMove)).rejects.toMatchObject({ code: "ALREADY_RETURNED" });
  });
});
