-- Selesai baca = halaman terakhir sama dengan jumlah halaman buku.
-- Merapikan data lama yang tidak sinkron, mis. ditandai beres saat jumlah
-- halaman buku belum diisi (tersimpan di halaman 0), atau jumlah halaman
-- dibetulkan admin sesudahnya. Hanya menyentuh progres berstatus SELESAI pada
-- buku yang jumlah halamannya diketahui. Log harian tidak diubah.
UPDATE "ReadingProgress" AS rp
SET "lastPage" = b."pages",
    "totalPages" = b."pages",
    "updatedAt" = CURRENT_TIMESTAMP
FROM "Book" AS b
WHERE rp."bookId" = b."id"
  AND rp."status" = 'SELESAI'
  AND b."pages" IS NOT NULL
  AND b."pages" > 0
  AND (rp."lastPage" <> b."pages" OR rp."totalPages" IS DISTINCT FROM b."pages");
