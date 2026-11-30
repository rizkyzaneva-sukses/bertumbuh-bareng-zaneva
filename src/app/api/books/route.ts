import { prisma } from "@/lib/db";
import { handler, json, fail } from "@/lib/http";
import { BookBody } from "@/lib/schemas";
import { visibleBooks } from "@/lib/book-access";
import { RAK_FILTER } from "@/lib/archive";
import { kabariBukuBaru, pushTerkonfigurasi } from "@/lib/push/kirim";

// Hanya buku yang ada di rak. Buku arsip tidak boleh muncul di daftar publik.
export const GET = handler({}, async (_req, { user }) => json({ ok: true, books: await prisma.book.findMany({ where: { ...RAK_FILTER, ...visibleBooks(user) }, orderBy: { title: "asc" } }) }));

/**
 * Tambah buku.
 *
 * Setelah buku tersimpan, semua anggota dikabari lewat Web Push.
 * Bos: *"App munculin notif dong kaya app rajinibadah biar semua dapet notif
 * klo ada buku baru"*.
 *
 * Notifikasi TIDAK boleh menggagalkan penyimpanan: kalau push error, buku tetap
 * masuk dan API tetap 201 — hanya push-nya yang gagal (dicatat di log).
 */
export const POST = handler({}, async (req, { user }) => {
  const data = BookBody.parse(await req.json());
  const ownerId = user.role === "ADMIN" ? data.ownerId ?? null : user.id;
  if (ownerId && user.role === "ADMIN" && !await prisma.user.count({ where: { id: ownerId } }))
    return fail("Pemilik buku tidak ditemukan.", 400);
  const fields = user.role === "ADMIN" ? data : { title: data.title, author: data.author, pages: data.pages };
  const book = await prisma.book.create({ data: { ...fields, ownerId } });

  let push: { terkonfigurasi: boolean; tujuan: number; terkirim: number; gagal: number; dihapus: number } | null = null;
  if (!book.ownerId && pushTerkonfigurasi()) {
    try {
      push = await kabariBukuBaru(book.title, book.author);
      console.log("[buku-baru] push:", JSON.stringify(push));
    } catch (e) {
      console.error("[buku-baru] push gagal:", String((e as Error).message ?? e));
    }
  }

  return json({ ok: true, book, push }, 201);
});
