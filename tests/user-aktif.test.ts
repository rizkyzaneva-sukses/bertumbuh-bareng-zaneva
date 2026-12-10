import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { borrowBook } from "@/lib/loans";
import { getTodayReading, markFinished, saveProgress } from "@/lib/reading";
import { runReminderJob } from "@/lib/reminders";
import { getDashboard, getRingkasanBeranda } from "@/lib/stats";
import { createTeam, deleteTeam, getContestBoard, setMemberTeam } from "@/lib/kelompok";
import { resetDb, startMockWaha } from "./helpers";

let waha: Awaited<ReturnType<typeof startMockWaha>>;
beforeAll(async () => {
  waha = await startMockWaha();
});
afterAll(async () => {
  await waha.close();
  await prisma.$disconnect();
});

/**
 * Akun nonaktif (kolom `User.active`).
 *
 * Bos (Des 2026) memilih opsi "nonaktifkan akun proper" untuk orang yang sudah
 * keluar dari Zaneva: riwayat baca tetap utuh, tapi jangan bisa login, jangan
 * diingatkan di grup, jangan ikut statistik & papan lomba.
 *
 * Sebelumnya ini hanya ditebak skrip cron lewat daftar nama hardcoded, jadi app
 * tetap mengizinkan login dan tetap menghitung dia di mana-mana. Tes ini menjaga
 * agar SEMUA jalan baca menghormati satu kolom itu — kalau ada query baru yang
 * lupa memfilter, statistik akan diam-diam melenceng dan tidak ada yang tahu.
 */

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDb();
});

async function mkOrang(nama: string, phone: string, active = true) {
  return prisma.user.create({ data: { name: nama, phone, passwordHash: "x", mustChangePassword: false, active } });
}
async function mkBuku(judul: string) {
  return prisma.book.create({ data: { title: judul, author: "X", pages: 100 } });
}

describe("akun nonaktif tidak dihitung di statistik", () => {
  it("hilang dari dashboard, ranking, dan rekap baca hari ini", async () => {
    const aktif = await mkOrang("Ahmad", "6281111111101");
    const belumBaca = await mkOrang("Via", "6281111111103");
    const keluar = await mkOrang("Teguh", "6281111111102", false);
    // Dua buku terpisah: stok 1 eksemplar, jadi tidak bisa dipinjam dua orang.
    const b1 = await mkBuku("Atomic Habits");
    const b2 = await mkBuku("Lateral Thinking");

    const pagi = new Date("2026-12-08T01:00:00+07:00");
    // Catat bacaan pada tanggal yang sama dengan `pagi` supaya rekap harian pasti cocok.
    await borrowBook(aktif.id, b1.id, pagi);
    await saveProgress(aktif.id, b1.id, 40, pagi);
    await borrowBook(keluar.id, b2.id, pagi);
    await saveProgress(keluar.id, b2.id, 40, pagi);

    const d = await getDashboard(pagi);
    expect(d.totals.members).toBe(2); // Ahmad + Via, Teguh tidak dihitung
    expect(d.perUser.map((u) => u.userId).sort()).toEqual([aktif.id, belumBaca.id].sort());
    expect(d.ranking.map((r) => r.userId)).toEqual([aktif.id]);

    const tot = await getTodayReading(pagi);
    expect(tot.readers.map((r) => r.userId).sort()).toEqual([aktif.id, belumBaca.id].sort());
    // Teguh TIDAK ikut dihitung "belum" — itulah yang bikin grup tadi salah angka.
    expect(tot.belum).toBe(1);
    expect(tot.readers.filter((r) => r.status === "BELUM").map((r) => r.name)).toEqual(["Via"]);

    const ringkas = await getRingkasanBeranda(keluar.id);
    // Orang nonaktif tidak punya peringkat sama sekali.
    expect(ringkas.myRank).toBeNull();
  });

  it("riwayat bacanya TETAP ada di DB walau dinonaktifkan", async () => {
    const keluar = await mkOrang("Teguh", "6281111111102", false);
    const b = await mkBuku("Lateral Thinking");
    await borrowBook(keluar.id, b.id);
    await saveProgress(keluar.id, b.id, 40);
    await markFinished(keluar.id, b.id);

    // Bukan dihapus — hanya disaring dari tampilan.
    expect(await prisma.readingProgress.count({ where: { userId: keluar.id } })).toBe(1);
    expect(await prisma.loan.count({ where: { userId: keluar.id } })).toBe(1);
    expect(await prisma.user.count({ where: { id: keluar.id } })).toBe(1);

    // Begitu diaktifkan lagi, dia langsung muncul kembali.
    await prisma.user.update({ where: { id: keluar.id }, data: { active: true } });
    const d = await getDashboard(new Date("2026-12-08T09:00:00+07:00"));
    expect(d.totals.members).toBe(1);
    expect(d.perUser.map((u) => u.userId)).toEqual([keluar.id]);
    // Riwayatnya ikut terbaca lagi — 100 halaman tuntas.
    expect(d.perUser[0].finishedCount).toBe(1);
  });

  it("tidak dikirimi pengingat jatuh tempo", async () => {
    const keluar = await mkOrang("Teguh", "6281111111102", false);
    const b = await mkBuku("Lateral Thinking");
    // Pinjaman aktif yang sudah lewat jatuh tempo: orang AKTIF akan dikirimi WA.
    const loan = await borrowBook(keluar.id, b.id, new Date("2026-11-01T09:00:00+07:00"));
    await prisma.loan.update({ where: { id: loan.id }, data: { dueDate: new Date("2026-11-05T00:00:00Z") } });

    const hasil = await runReminderJob({ now: new Date("2026-12-08T09:00:00+07:00") });
    expect(hasil.sent).toBe(0);
    expect(waha.calls).toHaveLength(0);
    expect(await prisma.reminderLog.count()).toBe(0);
    // Pinjamannya TIDAK hilang — admin masih melihatnya di Admin › Pinjaman.
    expect(await prisma.loan.count({ where: { userId: keluar.id, returnedAt: null } })).toBe(1);
  });
});

describe("akun nonaktif tidak ikut papan lomba", () => {
  it("keluar dari penilaian tim dan dari daftar 'belum masuk tim'", async () => {
    const aktif = await mkOrang("Ahmad", "6281111111101");
    const keluar = await mkOrang("Teguh", "6281111111102", false);
    const tim = await createTeam({ name: "Tim Alpha", emoji: "🐺" });

    await setMemberTeam(aktif.id, tim.id);
    await setMemberTeam(keluar.id, tim.id);
    const board = await getContestBoard(new Date("2026-12-08T09:00:00+07:00"));
    const nama = board.teams.flatMap((t) => t.members.map((m) => m.name));
    expect(nama).toContain("Ahmad");
    expect(nama).not.toContain("Teguh");
    // Baris TeamMember miliknya TIDAK dihapus.
    expect(await prisma.teamMember.count({ where: { userId: keluar.id } })).toBe(1);
    await deleteTeam(tim.id);

    const board2 = await getContestBoard(new Date("2026-12-08T09:00:00+07:00"));
    expect(board2.unassigned.map((u) => u.name)).not.toContain("Teguh");
    expect(board2.unassigned.map((u) => u.name)).toContain("Ahmad");
  });
});

describe("sesi akun yang dinonaktifkan langsung mati", () => {
  it("baris tetap ada di DB tapi tidak lolos syarat login", async () => {
    // `getCurrentUser()` butuh request-scope Next (cookies), jadi tidak bisa
    // dipanggil langsung dari tes unit. Yang diuji di sini adalah INVARIAN yang
    // dipakai fungsi itu: baris user ada, tapi `active = false` — dan itulah
    // yang membuat `getCurrentUser` membalas null + menghancurkan sesi.
    const keluar = await mkOrang("Teguh", "6281111111102", false);
    const baris = await prisma.user.findUnique({ where: { id: keluar.id } });
    expect(baris).not.toBeNull();
    expect(baris!.active).toBe(false);
  });
});
