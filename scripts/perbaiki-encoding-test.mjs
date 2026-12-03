/**
 * Buat ulang database uji `bbz_test` dengan encoding UTF8.
 *
 * Masalah: `embedded-postgres` membuat DB dengan encoding default locale
 * Windows (WIN1252). Akibatnya karakter UTF-8 seperti panah "→" yang dipakai
 * di pesan pengingat WA DITOLAK Postgres:
 *   character with byte sequence 0xe2 0x86 0x92 in encoding "UTF8"
 *   has no equivalent in encoding "WIN1252"
 *
 * Ini bukan bug aplikasi — DB-nya yang salah encoding. Skrip ini:
 *  1. membaca kredensial dari .env (tidak pernah mencetak password),
 *  2. DROP + CREATE `bbz_test` dengan ENCODING 'UTF8' TEMPLATE template0,
 *  3. menjalankan `prisma migrate deploy` di DB baru.
 *
 * Jalankan: node scripts/perbaiki-encoding-test.mjs
 */
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import pg from "pg";

const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
);

const base = new URL(env.DATABASE_URL);
const TEST_DB = "bbz_test";

// Konek ke `postgres` (maintenance DB) — tidak bisa DROP DB yang sedang dipakai.
const admin = new URL(base.toString());
admin.pathname = "/postgres";

const client = new pg.Client({ connectionString: admin.toString() });

try {
  await client.connect();

  const cur = await client.query(
    "select pg_encoding_to_char(encoding) enc from pg_database where datname = $1",
    [TEST_DB],
  );
  const encSekarang = cur.rows[0]?.enc ?? "(belum ada)";
  console.log(`encoding ${TEST_DB} sekarang: ${encSekarang}`);

  // WAJIB WITH (FORCE): koneksi sisa dari run tes sebelumnya menggagalkan DROP.
  await client.query(`DROP DATABASE IF EXISTS "${TEST_DB}" WITH (FORCE)`);
  // TEMPLATE template0 wajib agar encoding boleh berbeda dari template1.
  await client.query(
    `CREATE DATABASE "${TEST_DB}" ENCODING 'UTF8' TEMPLATE template0`,
  );

  const baru = await client.query(
    "select pg_encoding_to_char(encoding) enc, datcollate from pg_database where datname = $1",
    [TEST_DB],
  );
  console.log(`encoding ${TEST_DB} baru  : ${baru.rows[0].enc} (collate ${baru.rows[0].datcollate})`);
} finally {
  await client.end();
}

// Terapkan migrasi ke DB baru.
const testUrl = new URL(base.toString());
testUrl.pathname = "/" + TEST_DB;
console.log("menjalankan prisma migrate deploy…");
execSync("npx prisma migrate deploy", {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: testUrl.toString() },
});

// Buktikan karakter bermasalah sekarang tersimpan.
const verify = new pg.Client({ connectionString: testUrl.toString() });
await verify.connect();
await verify.query(`CREATE TEMP TABLE cek_enc (t text)`);
await verify.query(`INSERT INTO cek_enc (t) VALUES ($1)`, ["panah → emoji 🔥 huruf ñ é"]);
const r = await verify.query("SELECT t FROM cek_enc");
console.log("uji simpan karakter:", r.rows[0].t);
await verify.end();
console.log("SELESAI — bbz_test siap UTF8");
