import { describe, expect, it } from "vitest";
import {
  booksToCsv,
  buildExportUrl,
  csvCell,
  EMPTY_CATEGORY_FILTER,
  exportFilename,
  exportMatchesFilter,
  formatBookIssues,
  normalizeExportKind,
  normalizeExportScope,
  type ExportBookRow,
} from "@/lib/book-export";

const SAMPLE: ExportBookRow[] = [
  {
    title: '10 Jurus "Terlarang", Kok Masih Mau Bisnis Cara Biasa?',
    author: "Ippho Santosa",
    ownerId: null,
    ownerName: "",
    category: "Bisnis & Strategi",
    pages: 234,
    stock: 3,
    active: 1,
    archivedAt: null,
    issues: { ringan: 1, berat: 0, hilang: 1 },
    synopsis: "Ringkasan baris 1\nbaris 2",
  },
  {
    title: "Catatan Pribadi Sinta",
    author: "Sinta",
    ownerId: "u-sinta",
    ownerName: "Sinta Dewi",
    category: "Parenting",
    pages: 120,
    stock: 1,
    active: 0,
    archivedAt: null,
    synopsis: "",
  },
  {
    title: "=SUM(A1:A2) Buku Arsip",
    author: "Anonim",
    ownerId: null,
    ownerName: "",
    category: "",
    pages: null,
    stock: 1,
    active: 0,
    archivedAt: "2026-11-20T00:00:00.000Z",
    synopsis: "",
  },
];

describe("book-export", () => {
  it("normalisasi parameter filter", () => {
    expect(normalizeExportKind("perusahaan")).toBe("perusahaan");
    expect(normalizeExportKind("pribadi")).toBe("pribadi");
    expect(normalizeExportKind("lain")).toBe("");
    expect(normalizeExportScope("arsip")).toBe("arsip");
    expect(normalizeExportScope("semua")).toBe("semua");
    expect(normalizeExportScope("ngawur")).toBe("rak");
  });

  it("csvCell mengutip koma, kutip ganda, baris baru, dan melindungi rumus", () => {
    expect(csvCell("Biasa")).toBe("Biasa");
    expect(csvCell('A, "B"')).toBe('"A, ""B"""');
    expect(csvCell("Baris 1\r\nBaris 2")).toBe('"Baris 1\nBaris 2"');
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell(42)).toBe("42");
    expect(csvCell(null)).toBe("");
  });

  it("formatBookIssues merangkum kondisi rusak/hilang", () => {
    expect(formatBookIssues()).toBe("");
    expect(formatBookIssues({ ringan: 0, berat: 0, hilang: 0 })).toBe("");
    expect(formatBookIssues({ ringan: 2, berat: 1, hilang: 0 })).toBe("2x rusak ringan, 1x rusak berat");
  });

  it("booksToCsv menyertakan BOM UTF-8, header lengkap, jenis perusahaan & milik pribadi, serta status", () => {
    const csv = booksToCsv(SAMPLE);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const body = csv.slice(1);
    expect(body).toContain("No,Judul,Penulis,Jenis,Pemilik,Kategori,Status,Halaman,Stok,Sedang Dipinjam,Tersedia,Catatan Kondisi,Sinopsis\r\n");
    expect(body).toContain('1,"10 Jurus ""Terlarang"", Kok Masih Mau Bisnis Cara Biasa?",Ippho Santosa,Perusahaan,,Bisnis & Strategi,Di rak,234,3,1,2,"1x rusak ringan, 1x hilang","Ringkasan baris 1\nbaris 2"\r\n');
    expect(body).toContain("2,Catatan Pribadi Sinta,Sinta,Milik Pribadi,Sinta Dewi,Parenting,Di rak,120,,,,,\r\n");
    expect(body).toContain("3,'=SUM(A1:A2) Buku Arsip,Anonim,Perusahaan,,,Arsip,,1,0,1,,\r\n");
  });

  it("exportMatchesFilter menyaring jenis, kategori, status rak/arsip, dan pencarian", () => {
    const pick = (filter: Parameters<typeof exportMatchesFilter>[1]) =>
      SAMPLE.filter((b) => exportMatchesFilter(b, filter)).map((b) => b.title);

    expect(pick({ kind: "", category: "", scope: "rak", q: "" })).toHaveLength(2);
    expect(pick({ kind: "perusahaan", category: "", scope: "rak", q: "" })).toEqual([SAMPLE[0].title]);
    expect(pick({ kind: "pribadi", category: "", scope: "rak", q: "" })).toEqual([SAMPLE[1].title]);
    expect(pick({ kind: "", category: "Parenting", scope: "semua", q: "" })).toEqual([SAMPLE[1].title]);
    expect(pick({ kind: "", category: EMPTY_CATEGORY_FILTER, scope: "semua", q: "" })).toEqual([SAMPLE[2].title]);
    expect(pick({ kind: "", category: "", scope: "arsip", q: "" })).toEqual([SAMPLE[2].title]);
    expect(pick({ kind: "", category: "", scope: "semua", q: "ippho" })).toEqual([SAMPLE[0].title]);
  });

  it("exportFilename dan buildExportUrl membentuk nama berkas dan query rapi", () => {
    expect(exportFilename({ kind: "", category: "", scope: "rak", dateKey: "2026-12-03" })).toBe("daftar-buku-semua-2026-12-03.csv");
    expect(exportFilename({ kind: "perusahaan", category: "Bisnis & Strategi", scope: "rak", dateKey: "2026-12-03" })).toBe(
      "daftar-buku-perusahaan-bisnis-strategi-2026-12-03.csv",
    );
    expect(exportFilename({ kind: "pribadi", category: EMPTY_CATEGORY_FILTER, scope: "arsip", dateKey: "2026-12-03" })).toBe(
      "daftar-buku-pribadi-tanpa-kategori-arsip-2026-12-03.csv",
    );
    expect(exportFilename({ kind: "", category: "", scope: "semua", dateKey: "2026-12-03" })).toBe(
      "daftar-buku-semua-rak-dan-arsip-2026-12-03.csv",
    );
    expect(buildExportUrl({ kind: "pribadi", category: "Parenting", scope: "semua", q: " sinta " })).toBe(
      "/api/admin/books/export?kind=pribadi&category=Parenting&scope=semua&q=sinta",
    );
  });
});
