import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { handler } from "@/lib/http";
import { displayPhone } from "@/lib/phone";
import {
  booksToCsv,
  EMPTY_CATEGORY_FILTER,
  exportFilename,
  normalizeExportKind,
  normalizeExportScope,
  type ExportBookIssues,
  type ExportBookRow,
} from "@/lib/book-export";

export const dynamic = "force-dynamic";

/**
 * Ekspor daftar buku (CSV) khusus admin.
 * Mendukung filter jenis (`perusahaan` / `pribadi`), kategori, status (`rak` / `arsip` / `semua`), dan pencarian.
 */
export const GET = handler({ admin: true }, async (req) => {
  const sp = req.nextUrl.searchParams;
  const kind = normalizeExportKind(sp.get("kind"));
  const scope = normalizeExportScope(sp.get("scope"));
  const category = (sp.get("category") ?? "").trim();
  const q = (sp.get("q") ?? "").trim();

  const where: Prisma.BookWhereInput = {};
  if (scope === "rak") where.archivedAt = null;
  else if (scope === "arsip") where.archivedAt = { not: null };

  if (kind === "perusahaan") where.ownerId = null;
  else if (kind === "pribadi") where.ownerId = { not: null };

  if (category === EMPTY_CATEGORY_FILTER) where.category = "";
  else if (category) where.category = category;

  if (q) {
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { author: { contains: q, mode: "insensitive" } },
    ];
  }

  const [books, active, damaged] = await Promise.all([
    prisma.book.findMany({
      where,
      include: { owner: { select: { name: true, phone: true } } },
      orderBy: { title: "asc" },
    }),
    prisma.loan.groupBy({ by: ["bookId"], where: { returnedAt: null }, _count: true }),
    prisma.loan.groupBy({
      by: ["bookId", "condition"],
      where: { condition: { in: ["RUSAK_RINGAN", "RUSAK_BERAT", "HILANG"] } },
      _count: true,
    }),
  ]);

  const activeMap = new Map(active.map((x) => [x.bookId, x._count]));
  const issueMap = new Map<string, ExportBookIssues>();
  for (const d of damaged) {
    const cur = issueMap.get(d.bookId) ?? { ringan: 0, berat: 0, hilang: 0 };
    if (d.condition === "RUSAK_RINGAN") cur.ringan += d._count;
    else if (d.condition === "RUSAK_BERAT") cur.berat += d._count;
    else if (d.condition === "HILANG") cur.hilang += d._count;
    issueMap.set(d.bookId, cur);
  }

  // Urutkan buku di rak lebih dulu, lalu arsip (masing-masing sudah urut judul A-Z).
  const ordered = [
    ...books.filter((b) => !b.archivedAt),
    ...books.filter((b) => !!b.archivedAt),
  ];

  const rows: ExportBookRow[] = ordered.map((b) => ({
    title: b.title,
    author: b.author,
    ownerId: b.ownerId,
    ownerName: b.owner ? b.owner.name || displayPhone(b.owner.phone) : "",
    category: b.category,
    pages: b.pages,
    stock: b.stock,
    active: activeMap.get(b.id) ?? 0,
    archivedAt: b.archivedAt,
    issues: issueMap.get(b.id),
    synopsis: b.synopsis,
  }));

  const csv = booksToCsv(rows);
  const filename = exportFilename({ kind, category, scope });

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
