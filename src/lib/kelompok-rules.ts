/**
 * Aturan LOMBA KELOMPOK — bagian MURNI (tanpa Prisma, tanpa DB).
 *
 * Bos: *"Tiap kelompok nanti bisa berlomba, tim yg bolong dihukum, tim yg lolos
 * kasih reward."*
 *
 * Semua perhitungan skor ada di sini dan menerima data mentah (daftar halaman
 * per orang per tanggal) supaya:
 *  1. bisa diuji tanpa database (lihat tests/kelompok.test.ts),
 *  2. angka di papan lomba bisa dijelaskan per baris — bukan kotak hitam,
 *  3. server dan halaman memakai rumus yang SAMA, jadi tidak mungkin beda
 *     antara "kata admin" dan "kata layar".
 *
 * Kenapa file ini tidak boleh mengimpor `prisma`/`pg`: komponen client butuh
 * konstanta & tipe di sini untuk menghitung pratinjau tanpa memanggil server.
 * Sama alasannya dengan `loan-rules.ts`.
 */

/** Target halaman per orang per hari kalau tidak diatur siapa pun. */
export const DAILY_TARGET_DEFAULT = 10;

/** Batas wajar target: 1 halaman (sangat ringan) sampai 100 (buku tebal). */
export const DAILY_TARGET_MIN = 1;
export const DAILY_TARGET_MAX = 100;

/** Poin default supaya lomba langsung "hidup" tanpa admin mengisi apa pun. */
export const REWARD_DEFAULT = 10;
export const PENALTY_DEFAULT = 5;

export const TEAM_NAME_MAX = 40;
export const TEAM_NOTE_MAX = 200;

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Satu orang pada satu tanggal, dilihat dari sisi lomba.
 *
 * `pages` = halaman yang BENAR-BENAR tercatat hari itu (dari `ReadingLog`).
 * `target` = target halaman yang berlaku untuk orang itu hari itu.
 */
export type MemberDay = {
  userId: string;
  name: string;
  dayKey: string;
  pages: number;
  target: number;
  /** Tim libur hari itu → tidak dinilai bolong walau 0 halaman. */
  offDay: boolean;
};

/** Hasil penilaian satu orang pada satu tanggal. */
export type MemberVerdict = {
  userId: string;
  name: string;
  pages: number;
  target: number;
  /** Selisih halaman terhadap target. Negatif = kurang. */
  gap: number;
  /** LOLOS | BOLONG | LIBUR */
  status: "LOLOS" | "BOLONG" | "LIBUR";
  /** Persentase pencapaian target, dijepit 0..100 supaya bar tidak meluber. */
  percent: number;
};

/** Hasil penilaian satu tim pada satu tanggal. */
export type TeamDayVerdict = {
  dayKey: string;
  members: MemberVerdict[];
  /** Tim lolos hanya kalau TIDAK ADA satu pun anggota berstatus BOLONG. */
  status: "LOLOS" | "BOLONG" | "LIBUR" | "KOSONG";
  totalPages: number;
  /** Berapa anggota yang bolong hari itu. */
  bolong: number;
  /** Berapa anggota yang lolos hari itu. */
  lolos: number;
  /** Target efektif hari itu (target terbesar antar anggota, lihat `teamTarget`). */
  target: number;
  /** Poin hari itu: +reward kalau lolos, −penalty kalau bolong, 0 kalau libur. */
  points: number;
};

/** Rekap satu tim sepanjang periode lomba. */
export type TeamScore = {
  teamId: string;
  name: string;
  emoji: string;
  color: string;
  /** Teks hadiah yang dijanjikan admin untuk tim ini. */
  prize: string;
  /** Teks hukuman untuk tim ini. */
  punishment: string;
  members: { userId: string; name: string; isLeader: boolean }[];
  /** Total poin seluruh hari. */
  points: number;
  /** Jumlah hari tim dinyatakan LOLOS. */
  daysLolos: number;
  /** Jumlah hari tim dinyatakan BOLONG. */
  daysBolong: number;
  /** Total halaman seluruh anggota sepanjang periode. */
  totalPages: number;
  /** Rincian per hari, urut tanggal naik. */
  days: TeamDayVerdict[];
  /** Anggota yang paling sering bolong — dasar penentuan "siapa dihukum". */
  pelanggar: { userId: string; name: string; bolong: number }[];
};

/** Jepit nilai target ke rentang wajar. Nilai rusak → default, bukan 1. */
export function clampTarget(value: unknown): number {
  // Number(null) === 0 dan 0 akan terjepit jadi 1 — nilai tidak ada harus
  // berarti "pakai default", bukan "target 1 halaman".
  if (value === null || value === undefined || value === "") return DAILY_TARGET_DEFAULT;
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n <= 0) return DAILY_TARGET_DEFAULT;
  return Math.min(DAILY_TARGET_MAX, Math.max(DAILY_TARGET_MIN, n));
}

/** Jepit poin hadiah/hukuman: 0..1000. 0 berarti fitur itu dimatikan. */
export function clampPoints(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1000, n);
}

export function isValidDayKey(key: string): boolean {
  return KEY_RE.test(key) && !Number.isNaN(Date.parse(key + "T00:00:00Z"));
}

/**
 * Target yang berlaku untuk satu tim.
 *
 * Prioritas: target tim (kalau > 0) → target global lomba.
 *
 * Kalau anggota tim punya target berbeda (kasus langka: admin menurunkan target
 * satu orang), yang dipakai adalah target TERBESAR. Aturan ini sengaja dipilih
 * supaya "lolos" berarti SEMUA anggota benar-benar mencapai standar tertinggi —
 * bukan rata-rata yang bisa menutupi satu orang yang jauh di bawah.
 */
export function effectiveTarget(teamTarget: number | null | undefined, globalTarget: number): number {
  const t = teamTarget && teamTarget > 0 ? teamTarget : globalTarget;
  return clampTarget(t);
}

/**
 * Nilai satu orang pada satu tanggal.
 *
 * Aturan yang mudah dijelaskan ke karyawan:
 *  - LIBUR kalau tim libur hari itu (tanggal merah / kebijakan admin).
 *  - LOLOS kalau halaman ≥ target.
 *  - BOLONG kalau halaman < target (termasuk 0 halaman).
 */
export function judgeMember(input: {
  userId: string;
  name: string;
  dayKey: string;
  pages: number;
  target: number;
  offDay: boolean;
}): MemberVerdict {
  const pages = Math.max(0, Math.trunc(input.pages || 0));
  const target = clampTarget(input.target);
  const gap = pages - target;
  const percent = target > 0 ? Math.max(0, Math.min(100, Math.round((pages / target) * 100))) : 0;
  let status: MemberVerdict["status"];
  if (input.offDay) status = "LIBUR";
  else if (gap >= 0) status = "LOLOS";
  else status = "BOLONG";
  return { userId: input.userId, name: input.name, pages, target, gap, status, percent };
}

/**
 * Nilai satu tim pada satu tanggal.
 *
 * `reward`/`penalty` = poin yang dikonfigurasi tim. Poin hari itu:
 *  - LIBUR  → 0 (libur tidak menghukum dan tidak memberi hadiah)
 *  - LOLOS  → +reward (semua anggota penuh)
 *  - BOLONG → −penalty × jumlah anggota bolong
 *
 * Kenapa penalti dikali jumlah orang bolong, bukan sekali per tim: Bos ingin
 * "tim yg bolong dihukum" — kalau tiga orang bolong hasilnya sama dengan satu
 * orang bolong, anggota yang rajin tidak punya alasan menegur temannya. Dengan
 * dikali, satu orang yang mangkir terasa langsung di poin tim.
 */
export function judgeTeamDay(input: {
  dayKey: string;
  members: MemberDay[];
  target: number;
  reward: number;
  penalty: number;
  offDay: boolean;
}): TeamDayVerdict {
  const target = clampTarget(input.target);
  const reward = clampPoints(input.reward);
  const penalty = clampPoints(input.penalty);
  const verdicts = input.members.map((m) =>
    judgeMember({
      userId: m.userId,
      name: m.name,
      dayKey: m.dayKey,
      pages: m.pages,
      target,
      offDay: input.offDay,
    }),
  );

  if (verdicts.length === 0)
    return {
      dayKey: input.dayKey,
      members: [],
      status: "KOSONG",
      totalPages: 0,
      bolong: 0,
      lolos: 0,
      target,
      points: 0,
    };

  const bolong = verdicts.filter((v) => v.status === "BOLONG").length;
  const lolos = verdicts.filter((v) => v.status === "LOLOS").length;
  const totalPages = verdicts.reduce((s, v) => s + v.pages, 0);

  let status: TeamDayVerdict["status"];
  let points = 0;
  if (input.offDay) {
    status = "LIBUR";
  } else if (bolong > 0) {
    status = "BOLONG";
    // `|| 0` membuang -0: `-penalty * 0` menghasilkan -0, dan itu tampil
    // sebagai "−0 poin" di layar serta gagal dibandingkan dengan 0.
    points = -penalty * bolong || 0;
  } else {
    status = "LOLOS";
    points = reward;
  }

  return { dayKey: input.dayKey, members: verdicts, status, totalPages, bolong, lolos, target, points };
}

/**
 * Susun skor lengkap satu tim untuk periode tertentu.
 *
 * `days` = daftar tanggal yang dinilai (sudah difilter: mulai lomba s/d hari ini
 * dan, kalau `weekdaysOnly`, tanpa Ahad). Pemanggil yang menyiapkan daftar itu
 * supaya file ini tetap murni (tidak tahu soal tanggal hari ini / zona waktu).
 *
 * PENTING: hari yang TIDAK ADA di `days` tidak dinilai sama sekali. Artinya
 * tanggal sebelum lomba mulai tidak bisa membuat tim terlihat bolong.
 */
export function scoreTeam(input: {
  teamId: string;
  name: string;
  emoji: string;
  color: string;
  prize?: string;
  punishment?: string;
  members: { userId: string; name: string; isLeader: boolean }[];
  /** halaman per (userId, dayKey). Tidak ada = 0 halaman. */
  pagesByUserDay: Map<string, number>;
  /** tanggal libur per dayKey. Tidak ada = hari biasa. */
  offDays: Set<string>;
  days: string[];
  target: number;
  reward: number;
  penalty: number;
}): TeamScore {
  const teamTarget = clampTarget(input.target);
  const days: TeamDayVerdict[] = [];
  const bolongByUser = new Map<string, number>();

  for (const dayKey of input.days) {
    const offDay = input.offDays.has(dayKey);
    const dayMembers: MemberDay[] = input.members.map((m) => ({
      userId: m.userId,
      name: m.name,
      dayKey,
      pages: input.pagesByUserDay.get(`${m.userId}:${dayKey}`) ?? 0,
      target: teamTarget,
      offDay,
    }));
    const v = judgeTeamDay({
      dayKey,
      members: dayMembers,
      target: teamTarget,
      reward: input.reward,
      penalty: input.penalty,
      offDay,
    });
    days.push(v);
    for (const m of v.members) {
      if (m.status === "BOLONG") bolongByUser.set(m.userId, (bolongByUser.get(m.userId) ?? 0) + 1);
    }
  }

  const points = days.reduce((s, d) => s + d.points, 0);
  const totalPages = days.reduce((s, d) => s + d.totalPages, 0);

  // "Pelanggar" = anggota dengan hari bolong terbanyak. Ini yang dipakai admin
  // untuk menentukan siapa yang dihukum — bukan menghukum seluruh tim buta.
  const pelanggar = input.members
    .map((m) => ({ userId: m.userId, name: m.name, bolong: bolongByUser.get(m.userId) ?? 0 }))
    .filter((p) => p.bolong > 0)
    .sort((a, b) => b.bolong - a.bolong || a.name.localeCompare(b.name));

  return {
    teamId: input.teamId,
    name: input.name,
    emoji: input.emoji,
    color: input.color,
    prize: input.prize ?? "",
    punishment: input.punishment ?? "",
    members: input.members,
    points,
    daysLolos: days.filter((d) => d.status === "LOLOS").length,
    daysBolong: days.filter((d) => d.status === "BOLONG").length,
    totalPages,
    days,
    pelanggar,
  };
}

/**
 * Urutkan papan lomba. Poin tertinggi menang; kalau poin sama, total halaman
 * terbanyak; kalau masih sama, nama tim (supaya urutannya stabil dan tidak
 * melompat-lompat tiap refresh).
 */
export function rankTeams(scores: TeamScore[]): (TeamScore & { rank: number })[] {
  const sorted = [...scores].sort(
    (a, b) => b.points - a.points || b.totalPages - a.totalPages || a.name.localeCompare(b.name),
  );
  let last = 0;
  let lastKey = "";
  return sorted.map((s, i) => {
    const key = `${s.points}|${s.totalPages}`;
    if (key !== lastKey) {
      last = i + 1;
      lastKey = key;
    }
    return { ...s, rank: last };
  });
}

/**
 * Daftar tanggal yang dinilai lomba.
 *
 * `todayKey` dikirim pemanggil (bukan dihitung di sini) supaya perilakunya bisa
 * diuji dengan tanggal tetap. Tanggal setelah hari ini TIDAK dinilai: kalau ikut
 * dinilai, semua tim terlihat "bolong" untuk hari yang belum terjadi.
 */
export function contestDays(input: {
  startKey: string;
  endKey: string;
  todayKey: string;
  weekdaysOnly: boolean;
}): string[] {
  if (!isValidDayKey(input.startKey) || !isValidDayKey(input.todayKey)) return [];
  const endRaw = input.endKey && isValidDayKey(input.endKey) ? input.endKey : input.todayKey;
  // Lomba yang belum mulai = tidak ada hari dinilai.
  if (input.startKey > input.todayKey) return [];
  const end = endRaw > input.todayKey ? input.todayKey : endRaw;
  if (end < input.startKey) return [];

  const out: string[] = [];
  let cursor = input.startKey;
  // Batas aman: lomba setahun (366 hari) cukup; lebih dari itu indikasi input salah.
  for (let guard = 0; guard < 400 && cursor <= end; guard++) {
    const dow = new Date(cursor + "T00:00:00Z").getUTCDay();
    if (!input.weekdaysOnly || dow !== 0) out.push(cursor);
    cursor = nextDay(cursor);
  }
  return out;
}

function nextDay(key: string): string {
  const d = new Date(key + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
