import { visibleBooks, type BookViewer } from "./book-access";
import sharp from "sharp";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/loans";

/** Penyaji bersama untuk URL lama dan varian .webp. Ukuran kecil disimpan di cache proses setelah pemeriksaan akses. */

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB — cukup untuk sampul 1000px
const OK_MIME = ["image/jpeg", "image/png", "image/webp"];

/**
 * Lebar yang boleh diminta.
 *
 * Kenapa daftar tetap, bukan angka bebas: kalau menerima sembarang angka,
 * orang bisa memaksa server merender ratusan ukuran berbeda (`?w=1`, `?w=2`,
 * …) dan menghabiskan CPU. Daftar ini menutup celah itu.
 */
export const LEBAR_DIIZINKAN = [56, 76, 112, 152, 160, 220, 320, 440];
const KUALITAS = 72;

/**
 * Cache hasil resize di memori proses (LRU sederhana).
 * Kunci memuat `versi` dari `?v=` sehingga sampul yang diganti admin tidak
 * memakai hasil lama.
 */
const cache = new Map<string, { body: Buffer; mime: string }>();
const CACHE_MAKS = 200;

function simpanCache(kunci: string, body: Buffer, mime: string) {
  if (cache.size >= CACHE_MAKS) {
    const tertua = cache.keys().next().value;
    if (tertua) cache.delete(tertua);
  }
  cache.set(kunci, { body, mime });
}

// Kepemilikan bisa berubah. Setiap permintaan harus melewati pemeriksaan akses di server.
const CACHE_HEADER = "private, no-store";

function balas(body: Buffer, mime: string, tambahan: Record<string, string> = {}) {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(body.length),
      "Cache-Control": CACHE_HEADER,
      ...tambahan,
    },
  });
}

/**
 * Sajikan sampul buku.
 *
 * `lebar` 0 / tidak dikenal → sajikan berkas asli apa adanya (pratinjau admin,
 * tautan lama). Selain itu diperkecil ke WebP sesuai daftar lebar.
 *
 * Pengecilan dilakukan DI SINI, bukan lewat /_next/image: optimizer bawaan
 * Next mengambil gambar tanpa cookie sesi → rute ini membalas 401 → semua
 * sampul rusak (dibuktikan di browser: 20/20 broken). Dengan resize di rute
 * ini, cookie browser ikut terkirim dan HP hanya mengunduh versi kecil.
 */
export async function sajikanSampul(id: string, lebar: number, versi: string, viewer: BookViewer): Promise<Response> {
  const cover = await prisma.bookCover.findUnique({ where: { bookId: id, book: visibleBooks(viewer) } });
  if (!cover) throw new AppError("NOT_FOUND", "Sampul tidak ada", 404);

  const asli = Buffer.from(cover.bytes);

  // Tanpa lebar yang dikenal → sajikan apa adanya. Menjaga pratinjau admin,
  // tautan lama, dan pemakaian di tempat lain tetap utuh.
  if (!LEBAR_DIIZINKAN.includes(lebar)) {
    return balas(asli, cover.mime);
  }

  const kunci = `${id}:${versi}:${lebar}`;
  const tersimpan = cache.get(kunci);
  if (tersimpan) {
    return balas(tersimpan.body, tersimpan.mime, { "X-Sampul-Cache": "HIT" });
  }

  // Kalau sharp gagal (mis. libvips tak tersedia di image), JANGAN balas
  // error — kirim gambar asli. Sampul wajib tetap tampil; optimasi nomor dua.
  try {
    const hasil = await sharp(asli)
      .resize({ width: lebar, withoutEnlargement: true })
      .webp({ quality: KUALITAS })
      .toBuffer();
    simpanCache(kunci, hasil, "image/webp");
    return balas(hasil, "image/webp", { "X-Sampul-Cache": "MISS" });
  } catch (e) {
    console.error("[cover] resize gagal, kirim asli:", (e as Error).message);
    return balas(asli, cover.mime, { "X-Sampul-Cache": "FALLBACK" });
  }
}

export { MAX_BYTES, OK_MIME };
