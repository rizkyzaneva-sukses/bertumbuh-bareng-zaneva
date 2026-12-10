-- Status AKTIF akun anggota (Des 2026).
--
-- Bos memilih opsi "nonaktifkan akun proper" untuk Teguh (sudah keluar dari
-- Zaneva): riwayat baca tetap, tapi jangan bisa login, jangan diingatkan di
-- grup, dan jangan ikut statistik/daftar tim.
--
-- Sebelumnya status ini hanya ditebak skrip cron lewat nama hardcoded
-- (`NONAKTIF = {"teguh"}` di D:\AGENTS\Silver Ranger\scripts\bbz_belum_baca.py)
-- sehingga app tetap mengizinkan login dan tetap menghitung dia di statistik.
--
-- Ditulis IDEMPOTENT (gaya migrasi repo ini): aman dijalankan berulang.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "active" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS "User_active_idx" ON "User"("active");
