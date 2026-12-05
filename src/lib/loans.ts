import { canSeeBook, COMPANY_BOOKS, type BookViewer } from "./book-access";
import { prisma } from "./db";
import { computeLoanDueDate, dateFromKey, jakartaKey, keyFromDbDate } from "./dates";
import { getLoanCountFrom, getLoanWorkingDays } from "./settings";
import { makeReturnToken, newNonce } from "./tokens";
import { stockLoss, type Condition } from "./conditions";
import { queueAfterReturnPrompt } from "./wa-prompts";
import { AppError } from "./errors";
import { MAX_ACTIVE_LOANS, effectiveStatus } from "./loan-status";
import type { ReturnedVia } from "../generated/prisma/client";

export { AppError } from "./errors";
export { MAX_ACTIVE_LOANS, effectiveStatus } from "./loan-status";

export async function borrowBook(userId: string, bookId: string, now = new Date()) {
  // Dibaca SEBELUM transaksi: aturan pinjam bisa diubah admin kapan saja, dan
  // query Setting di dalam transaksi panjang hanya menahan lock lebih lama.
  const loanDays = await getLoanWorkingDays();
  const anchor = await getLoanCountFrom();
  return prisma.$transaction(async (tx) => {
    // kunci baris user & buku supaya batas 2 buku dan stok aman dari balapan request
    const [viewer] = await tx.$queryRaw<BookViewer[]>`SELECT id, role FROM "User" WHERE id = ${userId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${bookId} FOR UPDATE`;
    const book = await tx.book.findUnique({ where: { id: bookId }, include: { access: { select: { userId: true } } } });
    if (!book || !canSeeBook(book.ownerId, viewer, book.access.map((a) => a.userId))) throw new AppError("BOOK_NOT_FOUND", "Buku tidak ditemukan", 404);
    if (book.ownerId) throw new AppError("PRIVATE_BOOK", "Buku pribadi dapat langsung dibaca tanpa dipinjam.", 409);
    // Buku yang diarsipkan hilang dari rak, jadi jangan bisa dipinjam lewat
    // jalur mana pun (tombol, detail buku, atau request langsung ke API).
    if (book.archivedAt) throw new AppError("ARCHIVED", "Buku ini sudah diarsipkan dan tidak bisa dipinjam.", 409);
    const active = await tx.loan.findMany({ where: { userId, returnedAt: null, book: COMPANY_BOOKS }, select: { bookId: true } });
    if (active.length >= MAX_ACTIVE_LOANS)
      throw new AppError("LIMIT", `Maksimal ${MAX_ACTIVE_LOANS} buku dalam satu waktu. Balikin dulu salah satu ya.`, 409);
    if (active.some((l) => l.bookId === bookId))
      throw new AppError("ALREADY", "Kamu sedang meminjam buku ini.", 409);
    const taken = await tx.loan.count({ where: { bookId, returnedAt: null } });
    if (taken >= book.stock) throw new AppError("NO_STOCK", "Semua eksemplar buku ini sedang dipinjam.", 409);
    const due = computeLoanDueDate(jakartaKey(now), loanDays, anchor);
    // Jika sebelumnya ditandai "Sedang baca di kantor", pindahkan mulus ke status pinjam bawa pulang
    // tanpa menghapus progres halaman terakhirnya.
    await tx.readingProgress.updateMany({
      where: { userId, bookId, readingSince: { not: null } },
      data: { readingSince: null },
    });
    return tx.loan.create({
      data: { userId, bookId, borrowedAt: now, dueDate: dateFromKey(due), status: "DIPINJAM" },
      include: { book: true },
    });
  });
}

export async function returnLoan(
  loanId: string,
  via: ReturnedVia,
  now = new Date(),
  condition: Condition = "BAIK",
  note?: string | null,
) {
  // updateMany bersyarat = atomik; hanya satu request yang menang
  const res = await prisma.loan.updateMany({
    where: { id: loanId, returnedAt: null },
    data: {
      returnedAt: now,
      returnedVia: via,
      status: "DIKEMBALIKAN",
      returnNonce: null,
      condition,
      conditionNote: note?.trim() ? note.trim().slice(0, 300) : null,
    },
  });
  if (res.count === 0) {
    const l = await prisma.loan.findUnique({ where: { id: loanId } });
    if (!l) throw new AppError("NOT_FOUND", "Peminjaman tidak ditemukan", 404);
    throw new AppError("ALREADY_RETURNED", "Buku ini sudah dikembalikan.", 409);
  }
  // Buku hilang = stok berkurang 1, supaya tidak terus dihitung tersedia.
  const loss = stockLoss(condition);
  if (loss > 0) {
    const loan = await prisma.loan.findUnique({ where: { id: loanId }, select: { bookId: true } });
    if (loan) {
      await prisma.book.updateMany({
        where: { id: loan.bookId, stock: { gte: loss } },
        data: { stock: { decrement: loss } },
      });
    }
  }
  const done = await prisma.loan.findUniqueOrThrow({ where: { id: loanId }, include: { book: true, user: true } });

  // Tanya "beres bacanya?" lewat WA. Diantre dulu (bukan dikirim langsung)
  // supaya request balikin tidak menunggu WAHA — scheduler yang mengirim.
  // Buku HILANG tetap ditanya: yang hilang eksemplarnya, bukan bacaan orangnya.
  await queueAfterReturnPrompt(done.userId, done.bookId, done.id).catch((e) =>
    console.error("[wa-prompt] gagal antre:", String((e as Error).message ?? e)),
  );

  return done;
}

/**
 * Ubah pinjaman aktif (dibawa pulang) menjadi "Sedang baca di kantor" (buku kembali di rak).
 *
 * - Menutup transaksi Loan (stok rak langsung tersedia lagi, slot pinjam berkurang, tidak ada jatuh tempo).
 * - TIDAK mengirim WA "beres bacanya?" karena orangnya memang masih lanjut membaca di kantor.
 * - Mengaktifkan `ReadingProgress.readingSince` (memakai tanggal mulai pinjam agar riwayat mulainya akurat)
 *   dan mempertahankan `lastPage` yang sudah dicatat.
 */
export async function moveLoanToReading(
  loanId: string,
  via: Extract<ReturnedVia, "USER" | "ADMIN">,
  now = new Date(),
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Loan" WHERE id = ${loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({ where: { id: loanId }, include: { book: true } });
    if (!loan) throw new AppError("NOT_FOUND", "Peminjaman tidak ditemukan", 404);
    if (loan.returnedAt) throw new AppError("ALREADY_RETURNED", "Buku ini sudah dikembalikan.", 409);
    if (loan.book.archivedAt) {
      throw new AppError("ARCHIVED", "Buku ini sudah diarsipkan, jadi gunakan Tandai dikembalikan saja.", 409);
    }

    const updatedLoan = await tx.loan.update({
      where: { id: loanId },
      data: {
        returnedAt: now,
        returnedVia: via,
        status: "DIKEMBALIKAN",
        returnNonce: null,
        condition: "BAIK",
      },
      include: { book: true, user: true },
    });

    const progress = await tx.readingProgress.upsert({
      where: { userId_bookId: { userId: loan.userId, bookId: loan.bookId } },
      create: {
        userId: loan.userId,
        bookId: loan.bookId,
        lastPage: 0,
        totalPages: loan.book.pages ?? null,
        status: "SEDANG_DIBACA",
        finishedAt: null,
        readingSince: loan.borrowedAt,
      },
      update: {
        totalPages: loan.book.pages ?? null,
        status: "SEDANG_DIBACA",
        finishedAt: null,
        readingSince: loan.borrowedAt,
      },
    });

    return { loan: updatedLoan, progress };
  });
}

/** Buat link pengembalian sekali pakai untuk sebuah peminjaman (nonce baru membatalkan link lama). */
export async function issueReturnToken(loanId: string, now = new Date()) {
  const nonce = newNonce();
  await prisma.loan.update({ where: { id: loanId }, data: { returnNonce: nonce } });
  return makeReturnToken(loanId, nonce, now.getTime() + 60 * 86400000);
}
