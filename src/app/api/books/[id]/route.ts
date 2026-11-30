import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { handler, json } from "@/lib/http";
import { BookBody } from "@/lib/schemas";
import { visibleBooks, type BookViewer } from "@/lib/book-access";
import type { Prisma } from "@/generated/prisma/client";

async function editableBook(tx: Prisma.TransactionClient, id: string, user: BookViewer) {
  // Kunci yang sama dengan borrowBook: jenis dan stok tidak bisa diubah saat pinjaman baru masuk.
  await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${id} FOR UPDATE`;
  const book = await tx.book.findUnique({ where: { ...visibleBooks(user), id } });
  if (!book) throw new AppError("NOT_FOUND", "Buku tidak ditemukan", 404);
  if (user.role !== "ADMIN" && book.ownerId !== user.id)
    throw new AppError("FORBIDDEN", "Hanya admin yang boleh mengelola buku perusahaan.", 403);
  return book;
}

export const PATCH = handler<{ id: string }>({}, async (req, { params, user }) => {
  const data = BookBody.partial().parse(await req.json());
  const updated = await prisma.$transaction(async (tx) => {
    const book = await editableBook(tx, params.id, user);
    if (user.role !== "ADMIN" && data.ownerId !== undefined && data.ownerId !== user.id)
      throw new AppError("FORBIDDEN", "Hanya admin yang boleh mengganti pemilik buku.", 403);
    if (data.ownerId && data.ownerId !== book.ownerId && !await tx.user.count({ where: { id: data.ownerId } }))
      throw new AppError("OWNER", "Pemilik buku tidak ditemukan.", 400);
    const fields = user.role === "ADMIN" ? data : { title: data.title, author: data.author, pages: data.pages };
    if (fields.stock !== undefined || (data.ownerId && !book.ownerId)) {
      const active = await tx.loan.count({ where: { bookId: book.id, returnedAt: null } });
      if (active && data.ownerId && !book.ownerId)
        throw new AppError("ACTIVE_LOANS", "Kembalikan semua pinjaman sebelum menjadikan buku ini pribadi.", 409);
      if (fields.stock !== undefined && fields.stock < active)
        throw new AppError("STOCK", `Stok tidak boleh di bawah jumlah yang sedang dipinjam (${active}).`, 409);
    }
    const saved = await tx.book.update({ where: { id: book.id }, data: fields });
    // Buku yang sudah tuntas tetap berhenti di halaman terakhir setelah jumlah halamannya dikoreksi.
    if (saved.pages && saved.pages !== book.pages) {
      await tx.readingProgress.updateMany({
        where: { bookId: book.id, status: "SELESAI" },
        data: { lastPage: saved.pages, totalPages: saved.pages },
      });
    }
    if (saved.ownerId && saved.ownerId !== book.ownerId)
      await tx.waPrompt.deleteMany({ where: { bookId: book.id, answeredAt: null } });
    return saved;
  });
  return json({ ok: true, book: updated });
});

export const DELETE = handler<{ id: string }>({}, async (_req, { params, user }) => {
  await prisma.$transaction(async (tx) => {
    const book = await editableBook(tx, params.id, user);
    const active = await tx.loan.count({ where: { bookId: book.id, returnedAt: null } });
    if (active) throw new AppError("ACTIVE_LOANS", `Buku ini sedang dipinjam (${active}). Tandai dikembalikan dulu sebelum dihapus.`, 409);
    await tx.book.delete({ where: { id: book.id } });
  });
  return json({ ok: true });
});
