import { prisma } from "./db";
import { AppError } from "./loans";

/**
 * Arsip buku.
 *
 * Bos: *"Sekalian tambahkan fitur arsipkan buku, takutnya saya butuh buat
 * pribadi"*.
 *
 * Bedanya dengan Hapus — ini yang penting dan sering salah dipahami:
 *
 * | | Arsip | Hapus |
 * |---|---|---|
 * | Muncul di rak anggota | tidak | tidak |
 * | Bisa dipinjam | tidak | tidak |
 * | Sampul tersimpan | ya | ikut hilang |
 * | Riwayat pinjam | utuh | ikut hilang |
 * | Progres baca anggota | utuh | ikut hilang |
 * | Bisa dibalikin | **ya, satu klik** | tidak |
 *
 * Jadi arsip = "buku ini saya simpan dulu", hapus = "buku ini memang dibuang".
 */

/** Filter untuk query yang hanya mau buku yang ADA DI RAK. */
export const RAK_FILTER = { archivedAt: null } as const;

/** Filter untuk query yang hanya mau buku yang DIARSIPKAN. */
export const ARSIP_FILTER = { archivedAt: { not: null } } as const;

export type ArchiveResult = {
  id: string;
  title: string;
  archived: boolean;
  /** Berapa pinjaman yang masih berjalan saat diarsipkan — semuanya otomatis dikembalikan. */
  returnedLoans: number;
};

/**
 * Arsipkan / kembalikan buku ke rak.
 *
 * Aturan:
 *
 *  - Mengarsipkan buku yang SEDANG DIPINJAM **otomatis mengembalikan**
 *    pinjamannya. Bos: *"setelah arsip otomatis kembalikan, bukunya tidak
 *    akan ada di status minjam orangnya"*. Pinjaman ditandai dikembalikan
 *    oleh admin dengan kondisi Baik, jadi buku hilang dari status pinjam
 *    peminjam, tidak ada jatuh tempo, dan pengingat WA berhenti. Progres
 *    halaman peminjam tetap utuh.
 *  - Pertanyaan WA "beres bacanya?" sengaja TIDAK dikirim: peminjam tidak
 *    merasa mengembalikan apa-apa, jadi pesan "terima kasih sudah
 *    mengembalikan" justru membingungkan.
 *  - Sebelumnya (sampai Des 2026) pinjaman dibiarkan berjalan. Buku yang
 *    diarsipkan ulang ikut membersihkan pinjaman lama seperti itu.
 *  - Buku yang sudah diarsipkan lalu diarsipkan lagi = tidak error (idempoten),
 *    tanggal arsip pertama yang dipertahankan supaya tidak "muda lagi".
 */
export async function setArchived(bookId: string, archived: boolean, now = new Date()): Promise<ArchiveResult> {
  return prisma.$transaction(async (tx) => {
    // Kunci baris buku supaya tidak ada pinjaman baru yang lolos di antara
    // "kembalikan semua pinjaman" dan "tandai arsip" (borrowBook mengunci baris yang sama).
    await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${bookId} FOR UPDATE`;
    const book = await tx.book.findUnique({
      where: { id: bookId },
      select: { id: true, title: true, archivedAt: true },
    });
    if (!book) throw new AppError("NOT_FOUND", "Buku tidak ditemukan", 404);

    let returnedLoans = 0;
    if (archived) {
      const res = await tx.loan.updateMany({
        where: { bookId, returnedAt: null },
        data: {
          returnedAt: now,
          returnedVia: "ADMIN",
          status: "DIKEMBALIKAN",
          returnNonce: null,
          condition: "BAIK",
          conditionNote: "Otomatis dikembalikan karena buku diarsipkan",
        },
      });
      returnedLoans = res.count;
    }

    // Sudah sesuai permintaan → jangan memundurkan/memajukan tanggal arsip.
    const sudah = book.archivedAt !== null;
    if (sudah !== archived) {
      await tx.book.update({
        where: { id: book.id },
        data: { archivedAt: archived ? now : null },
      });
      console.log(
        `[arsip] "${book.title}" ${archived ? "diarsipkan" : "dikembalikan ke rak"}` +
          (returnedLoans ? ` (${returnedLoans} pinjaman otomatis dikembalikan)` : ""),
      );
    }
    return { id: book.id, title: book.title, archived, returnedLoans };
  });
}

/** Buku yang boleh dipinjam: ada di rak DAN stoknya belum habis. */
export async function assertBorrowable(bookId: string) {
  const book = await prisma.book.findUnique({
    where: { id: bookId, ownerId: null },
    select: { id: true, title: true, archivedAt: true },
  });
  if (!book) throw new AppError("BOOK_NOT_FOUND", "Buku tidak ditemukan", 404);
  if (book.archivedAt) throw new AppError("ARCHIVED", "Buku ini sudah diarsipkan dan tidak bisa dipinjam.", 409);
  return book;
}
