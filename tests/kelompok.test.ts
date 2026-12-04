import { describe, expect, it } from "vitest";
import {
  clampPoints,
  clampTarget,
  contestDays,
  DAILY_TARGET_DEFAULT,
  effectiveTarget,
  judgeMember,
  judgeTeamDay,
  rankTeams,
  scoreTeam,
  type TeamScore,
} from "@/lib/kelompok-rules";

/**
 * Tes aturan lomba kelompok.
 *
 * Yang dijaga di sini bukan "kodenya jalan", tapi **aturan mainnya tidak
 * berubah diam-diam**. Poin dan hukuman adalah janji ke karyawan; kalau rumus
 * bergeser tanpa sadar, tim yang sudah menang bisa tiba-tiba kalah.
 */

const m = (userId: string, name: string, pages: number, target = 10, offDay = false) => ({
  userId,
  name,
  dayKey: "2026-12-01",
  pages,
  target,
  offDay,
});

describe("clampTarget / clampPoints", () => {
  it("nilai tidak ada = default, BUKAN 1", () => {
    // Number(null) === 0; kalau 0 terjepit jadi 1, target jadi 1 halaman
    // dan semua orang "lolos" — lomba kehilangan arti.
    expect(clampTarget(null)).toBe(DAILY_TARGET_DEFAULT);
    expect(clampTarget(undefined)).toBe(DAILY_TARGET_DEFAULT);
    expect(clampTarget("")).toBe(DAILY_TARGET_DEFAULT);
    expect(clampTarget(0)).toBe(DAILY_TARGET_DEFAULT);
    expect(clampTarget("abc")).toBe(DAILY_TARGET_DEFAULT);
  });

  it("dijepit ke rentang 1..100", () => {
    expect(clampTarget(1)).toBe(1);
    expect(clampTarget(9999)).toBe(100);
    expect(clampTarget(-5)).toBe(DAILY_TARGET_DEFAULT);
  });

  it("poin: negatif jadi 0, maksimal 1000", () => {
    expect(clampPoints(-1)).toBe(0);
    expect(clampPoints(5000)).toBe(1000);
    expect(clampPoints(null)).toBe(0);
  });
});

describe("judgeMember — inti aturan bolong", () => {
  it("halaman ≥ target = LOLOS", () => {
    expect(judgeMember(m("a", "Ani", 10)).status).toBe("LOLOS");
    expect(judgeMember(m("a", "Ani", 12)).status).toBe("LOLOS");
  });

  it("halaman < target = BOLONG, termasuk 0", () => {
    expect(judgeMember(m("a", "Ani", 9)).status).toBe("BOLONG");
    expect(judgeMember(m("a", "Ani", 0)).status).toBe("BOLONG");
  });

  it("hari libur = LIBUR walau 0 halaman", () => {
    expect(judgeMember(m("a", "Ani", 0, 10, true)).status).toBe("LIBUR");
  });

  it("persen dijepit 0..100 supaya bar tidak meluber", () => {
    expect(judgeMember(m("a", "Ani", 5, 10)).percent).toBe(50);
    expect(judgeMember(m("a", "Ani", 50, 10)).percent).toBe(100);
  });

  it("angka halaman negatif / rusak dianggap 0", () => {
    expect(judgeMember(m("a", "Ani", -20)).pages).toBe(0);
  });
});

describe("judgeTeamDay — tim lolos hanya kalau TIDAK ADA yang bolong", () => {
  const base = { dayKey: "2026-12-01", target: 10, reward: 10, penalty: 5, offDay: false };

  it("semua penuh = LOLOS, dapat reward", () => {
    const v = judgeTeamDay({ ...base, members: [m("a", "Ani", 10), m("b", "Budi", 15)] });
    expect(v.status).toBe("LOLOS");
    expect(v.points).toBe(10);
    expect(v.lolos).toBe(2);
    expect(v.bolong).toBe(0);
  });

  it("satu orang bolong = tim BOLONG, kena penalti", () => {
    const v = judgeTeamDay({ ...base, members: [m("a", "Ani", 20), m("b", "Budi", 3)] });
    expect(v.status).toBe("BOLONG");
    expect(v.bolong).toBe(1);
    expect(v.points).toBe(-5);
  });

  it("penalti dikali JUMLAH orang bolong, bukan sekali per tim", () => {
    // Kalau tiga orang bolong sama hukumannya dengan satu orang bolong,
    // anggota yang rajin tidak punya alasan menegur temannya.
    const v = judgeTeamDay({
      ...base,
      members: [m("a", "Ani", 10), m("b", "Budi", 0), m("c", "Citra", 2), m("d", "Dodi", 5)],
    });
    expect(v.bolong).toBe(3);
    expect(v.points).toBe(-15);
  });

  it("tim libur = 0 poin, bukan hadiah & bukan hukuman", () => {
    const v = judgeTeamDay({ ...base, offDay: true, members: [m("a", "Ani", 0, 10, true)] });
    expect(v.status).toBe("LIBUR");
    expect(v.points).toBe(0);
  });

  it("tim tanpa anggota = KOSONG, tidak dihukum", () => {
    const v = judgeTeamDay({ ...base, members: [] });
    expect(v.status).toBe("KOSONG");
    expect(v.points).toBe(0);
  });

  it("reward/penalty 0 = fitur dimatikan, status tetap dihitung", () => {
    const v = judgeTeamDay({
      dayKey: "2026-12-01",
      target: 10,
      reward: 0,
      penalty: 0,
      offDay: false,
      members: [m("a", "Ani", 0)],
    });
    expect(v.status).toBe("BOLONG");
    expect(v.points).toBe(0);
  });
});

describe("scoreTeam — rekap periode", () => {
  const members = [
    { userId: "a", name: "Ani", isLeader: true },
    { userId: "b", name: "Budi", isLeader: false },
  ];

  it("menjumlahkan poin semua hari & mencatat pelanggar", () => {
    const pages = new Map<string, number>([
      ["a:2026-12-01", 10],
      ["b:2026-12-01", 10],
      ["a:2026-12-02", 10],
      ["b:2026-12-02", 0],
    ]);
    const s = scoreTeam({
      teamId: "t1",
      name: "Rajin",
      emoji: "🔥",
      color: "green",
      members,
      pagesByUserDay: pages,
      offDays: new Set<string>(),
      days: ["2026-12-01", "2026-12-02"],
      target: 10,
      reward: 10,
      penalty: 5,
    });
    expect(s.points).toBe(5); // +10 (lolos) −5 (bolong)
    expect(s.daysLolos).toBe(1);
    expect(s.daysBolong).toBe(1);
    expect(s.totalPages).toBe(30);
    expect(s.pelanggar).toEqual([{ userId: "b", name: "Budi", bolong: 1 }]);
  });

  it("hari tanpa catatan = 0 halaman = bolong (bukan diabaikan)", () => {
    const s = scoreTeam({
      teamId: "t1",
      name: "X",
      emoji: "",
      color: "accent",
      members,
      pagesByUserDay: new Map(),
      offDays: new Set<string>(),
      days: ["2026-12-01"],
      target: 10,
      reward: 10,
      penalty: 5,
    });
    expect(s.days[0].status).toBe("BOLONG");
    expect(s.points).toBe(-10); // 2 orang bolong × 5
  });

  it("hari libur tidak masuk hitungan bolong", () => {
    const s = scoreTeam({
      teamId: "t1",
      name: "X",
      emoji: "",
      color: "accent",
      members,
      pagesByUserDay: new Map(),
      offDays: new Set(["2026-12-01"]),
      days: ["2026-12-01"],
      target: 10,
      reward: 10,
      penalty: 5,
    });
    expect(s.days[0].status).toBe("LIBUR");
    expect(s.daysBolong).toBe(0);
    expect(s.points).toBe(0);
  });
});

describe("rankTeams — urutan papan lomba", () => {
  const t = (name: string, points: number, totalPages: number): TeamScore => ({
    teamId: name,
    name,
    emoji: "",
    color: "accent",
    members: [],
    points,
    daysLolos: 0,
    daysBolong: 0,
    totalPages,
    days: [],
    pelanggar: [],
  });

  it("poin tertinggi menang; seri poin → halaman terbanyak", () => {
    const r = rankTeams([t("B", 10, 100), t("A", 20, 50), t("C", 10, 200)]);
    expect(r.map((x) => x.name)).toEqual(["A", "C", "B"]);
    expect(r[0].rank).toBe(1);
  });

  it("nilai sama = peringkat sama (1,1,3) dan urutan stabil", () => {
    const r = rankTeams([t("Z", 10, 100), t("A", 10, 100), t("M", 5, 50)]);
    expect(r.map((x) => x.rank)).toEqual([1, 1, 3]);
    expect(r.map((x) => x.name)).toEqual(["A", "Z", "M"]);
  });
});

describe("contestDays — tanggal yang dinilai", () => {
  it("dari mulai s/d hari ini, TIDAK termasuk masa depan", () => {
    // Kalau hari depan ikut dinilai, semua tim tampak bolong untuk hari
    // yang belum terjadi.
    const d = contestDays({
      startKey: "2026-12-01",
      endKey: "",
      todayKey: "2026-12-03",
      weekdaysOnly: false,
    });
    expect(d).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
  });

  it("endKey lebih awal memotong periode", () => {
    const d = contestDays({
      startKey: "2026-12-01",
      endKey: "2026-12-02",
      todayKey: "2026-12-10",
      weekdaysOnly: false,
    });
    expect(d).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("lomba belum mulai = tidak ada hari dinilai", () => {
    expect(
      contestDays({ startKey: "2026-12-05", endKey: "", todayKey: "2026-12-03", weekdaysOnly: false }),
    ).toEqual([]);
  });

  it("weekdaysOnly membuang Ahad saja", () => {
    // 2026-12-06 = Ahad
    const d = contestDays({
      startKey: "2026-12-05",
      endKey: "",
      todayKey: "2026-12-07",
      weekdaysOnly: true,
    });
    expect(d).toEqual(["2026-12-05", "2026-12-07"]);
  });

  it("tanggal rusak = kosong, bukan crash", () => {
    expect(
      contestDays({ startKey: "bukan-tanggal", endKey: "", todayKey: "2026-12-03", weekdaysOnly: false }),
    ).toEqual([]);
  });
});

describe("effectiveTarget", () => {
  it("target tim menang atas target global", () => {
    expect(effectiveTarget(20, 10)).toBe(20);
  });
  it("tim tanpa target ikut global", () => {
    expect(effectiveTarget(0, 15)).toBe(15);
    expect(effectiveTarget(null, 15)).toBe(15);
  });
});
