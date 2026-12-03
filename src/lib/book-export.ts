import { jakartaKey } from "./dates";

export type ExportKind = "" | "perusahaan" | "pribadi";
export type ExportScope = "rak" | "arsip" | "semua";

export const EMPTY_CATEGORY_FILTER = "__kosong__";

export type ExportBookIssues = {
  ringan: number;
  berat: number;
  hilang: number;
};

export type ExportBookRow = {
  title: string;
  author: string;
  ownerId: string | null;
  ownerName: string;
  category: string;
  pages: number | null;
  stock: number;
  active: number;
  archivedAt: string | Date | null;
  issues?: ExportBookIssues;
  synopsis: string;
};

export type ExportFilter = {
  kind: ExportKind;
  category: string;
  scope: ExportScope;
  q: string;
};

export function normalizeExportKind(raw?: string | null): ExportKind {
  if (raw === "perusahaan" || raw === "pribadi") return raw;
  return "";
}

export function normalizeExportScope(raw?: string | null): ExportScope {
  if (raw === "rak" || raw === "arsip" || raw === "semua") return raw;
  return "rak";
}

export function exportMatchesFilter(
  book: Pick<ExportBookRow, "ownerId" | "category" | "title" | "author" | "archivedAt">,
  filter: ExportFilter,
): boolean {
  if (filter.scope === "rak" && book.archivedAt) return false;
  if (filter.scope === "arsip" && !book.archivedAt) return false;
  if (filter.kind === "perusahaan" && book.ownerId !== null) return false;
  if (filter.kind === "pribadi" && book.ownerId === null) return false;
  if (filter.category === EMPTY_CATEGORY_FILTER) {
    if (book.category.trim() !== "") return false;
  } else if (filter.category && book.category !== filter.category) {
    return false;
  }
  const q = filter.q.trim().toLowerCase();
  if (q && !book.title.toLowerCase().includes(q) && !book.author.toLowerCase().includes(q)) return false;
  return true;
}

export function formatBookIssues(issues?: ExportBookIssues): string {
  if (!issues) return "";
  const parts: string[] = [];
  if (issues.ringan > 0) parts.push(`${issues.ringan}x rusak ringan`);
  if (issues.berat > 0) parts.push(`${issues.berat}x rusak berat`);
  if (issues.hilang > 0) parts.push(`${issues.hilang}x hilang`);
  return parts.join(", ");
}

/**
 * Format satu sel CSV (RFC 4180) dengan perlindungan rumus spreadsheet
 * supaya judul/sinopsis yang diawali =, +, -, @ tidak dieksekusi Excel.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "number" ? String(value) : value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (typeof value === "string" && /^[=+\-@\t]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const BOOK_CSV_HEADERS = [
  "No",
  "Judul",
  "Penulis",
  "Jenis",
  "Pemilik",
  "Kategori",
  "Status",
  "Halaman",
  "Stok",
  "Sedang Dipinjam",
  "Tersedia",
  "Catatan Kondisi",
  "Sinopsis",
] as const;

/** Bangun berkas CSV UTF-8 (dengan BOM) agar langsung rapi dibuka di Excel & Google Sheets. */
export function booksToCsv(rows: ExportBookRow[]): string {
  const lines: string[] = [BOOK_CSV_HEADERS.map((h) => csvCell(h)).join(",")];
  rows.forEach((b, idx) => {
    const isPersonal = b.ownerId !== null;
    const cells = [
      idx + 1,
      b.title,
      b.author,
      isPersonal ? "Milik Pribadi" : "Perusahaan",
      isPersonal ? b.ownerName : "",
      b.category,
      b.archivedAt ? "Arsip" : "Di rak",
      b.pages ?? "",
      isPersonal ? "" : b.stock,
      isPersonal ? "" : b.active,
      isPersonal ? "" : Math.max(0, b.stock - b.active),
      formatBookIssues(b.issues),
      b.synopsis,
    ];
    lines.push(cells.map((c) => csvCell(c)).join(","));
  });
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function exportFilename(opts: {
  kind: ExportKind;
  category: string;
  scope: ExportScope;
  dateKey?: string;
}): string {
  const parts = ["daftar-buku", opts.kind || "semua"];
  if (opts.category === EMPTY_CATEGORY_FILTER) {
    parts.push("tanpa-kategori");
  } else if (opts.category) {
    const slug = slugPart(opts.category);
    if (slug) parts.push(slug);
  }
  if (opts.scope === "arsip") parts.push("arsip");
  else if (opts.scope === "semua") parts.push("rak-dan-arsip");
  parts.push(opts.dateKey ?? jakartaKey(new Date()));
  return `${parts.join("-")}.csv`;
}

export function buildExportUrl(filter: ExportFilter): string {
  const params = new URLSearchParams();
  if (filter.kind) params.set("kind", filter.kind);
  if (filter.category) params.set("category", filter.category);
  params.set("scope", filter.scope);
  const q = filter.q.trim();
  if (q) params.set("q", q);
  return `/api/admin/books/export?${params.toString()}`;
}
