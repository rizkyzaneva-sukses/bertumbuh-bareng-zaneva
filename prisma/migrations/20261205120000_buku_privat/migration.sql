-- Berbagi buku pribadi ke orang tertentu (di luar pemilik & admin).
-- Bos (Des 2026): "Modul WCM ... buku ini hanya untuk saya dan Risma".
-- Risma rolenya MEMBER, jadi butuh tabel izin terpisah.
--
-- Ditulis IDEMPOTENT (gaya migrasi repo ini): aman dijalankan berulang,
-- tidak ada DROP, tidak menyentuh data lama.

CREATE TABLE IF NOT EXISTS "BookAccess" (
  "id"        TEXT NOT NULL,
  "bookId"    TEXT NOT NULL,
  "userId"    TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BookAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BookAccess_bookId_userId_key" ON "BookAccess"("bookId", "userId");
CREATE INDEX IF NOT EXISTS "BookAccess_userId_idx" ON "BookAccess"("userId");
CREATE INDEX IF NOT EXISTS "BookAccess_bookId_idx" ON "BookAccess"("bookId");

DO $$ BEGIN
  ALTER TABLE "BookAccess"
    ADD CONSTRAINT "BookAccess_bookId_fkey"
    FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "BookAccess"
    ADD CONSTRAINT "BookAccess_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
