import { prisma } from "@/lib/db";
import { AppError, moveLoanToReading } from "@/lib/loans";
import { toProgressView } from "@/lib/reading";
import { handler, json } from "@/lib/http";

/**
 * Ubah pinjaman aktif (dibawa pulang) menjadi "Sedang baca di kantor" (buku kembali di rak).
 * Boleh dilakukan oleh peminjam sendiri maupun admin.
 */
export const POST = handler<{ id: string }>({}, async (_req, { user, params }) => {
  const loan = await prisma.loan.findUnique({ where: { id: params.id } });
  if (!loan) throw new AppError("NOT_FOUND", "Peminjaman tidak ditemukan", 404);

  const isAdmin = user.role === "ADMIN";
  const isOwner = loan.userId === user.id;
  if (!isOwner && !isAdmin) throw new AppError("FORBIDDEN", "Ini bukan pinjamanmu", 403);

  const res = await moveLoanToReading(loan.id, isOwner ? "USER" : "ADMIN");
  return json({
    ok: true,
    loan: { id: res.loan.id, returnedAt: res.loan.returnedAt },
    progress: toProgressView(res.progress),
  });
});
