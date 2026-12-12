import { prisma } from "./db";

/**
 * Riwayat pinjam (bawa pulang) buku — khusus admin. Dipakai di detail buku dan
 * di Dasbor tab "Per buku" supaya admin bisa menjawab *"buku ini sudah/sedang
 * dipinjam siapa saja?"*.
 *
 * Sengaja mengambil nama langsung dari relasi user (bukan dari daftar user
 * aktif seperti `getDashboard`), supaya peminjam yang akunnya sudah
 * dinonaktifkan tetap tampil namanya, bukan "?".
 */
export async function getLoanHistory(bookIds: string[]) {
  if (bookIds.length === 0) return new Map<string, LoanHistoryRow[]>();
  const rows = await prisma.loan.findMany({
    where: { bookId: { in: bookIds } },
    select: {
      id: true,
      bookId: true,
      userId: true,
      borrowedAt: true,
      dueDate: true,
      returnedAt: true,
      returnedVia: true,
      status: true,
      condition: true,
      conditionNote: true,
      renewCount: true,
      user: { select: { name: true, phone: true, active: true } },
    },
    orderBy: { borrowedAt: "desc" },
  });
  const byBook = new Map<string, LoanHistoryRow[]>();
  for (const r of rows) {
    const list = byBook.get(r.bookId);
    if (list) list.push(r);
    else byBook.set(r.bookId, [r]);
  }
  return byBook;
}

export type LoanHistoryRow = {
  id: string;
  bookId: string;
  userId: string;
  borrowedAt: Date;
  dueDate: Date;
  returnedAt: Date | null;
  returnedVia: "LINK" | "USER" | "ADMIN" | null;
  status: "DIPINJAM" | "TERLAMBAT" | "DIKEMBALIKAN";
  condition: string | null;
  conditionNote: string | null;
  renewCount: number;
  user: { name: string; phone: string; active: boolean };
};
