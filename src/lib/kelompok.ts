/**
 * Akses database untuk LOMBA KELOMPOK.
 *
 * Semua RUMUS ada di `kelompok-rules.ts` (murni, teruji tanpa DB). File ini
 * hanya: ambil data mentah → serahkan ke rules → kembalikan hasil.
 *
 * PENTING: file ini menyentuh Prisma, jadi JANGAN diimpor komponen client.
 */
import { prisma } from "./db";
import { AppError } from "./errors";
import { displayPhone } from "./phone";
import { jakartaKey } from "./dates";
import {
  clampPoints,
  clampTarget,
  contestDays,
  DAILY_TARGET_DEFAULT,
  effectiveTarget,
  isValidDayKey,
  rankTeams,
  REWARD_DEFAULT,
  PENALTY_DEFAULT,
  scoreTeam,
  TEAM_NAME_MAX,
  TEAM_NOTE_MAX,
  type TeamScore,
} from "./kelompok-rules";

const label = (name: string, phone: string) => name.trim() || displayPhone(phone);

/** Kebijakan lomba yang berlaku. Dibuat otomatis kalau belum ada. */
export async function getContest(now = new Date()) {
  const existing = await prisma.teamContest.findUnique({ where: { id: "default" } });
  if (existing) return existing;
  // Lomba dimulai hari ini saat pertama kali dibuka — lebih masuk akal daripada
  // tanggal kosong yang membuat papan lomba menampilkan "belum mulai".
  return prisma.teamContest.create({
    data: { id: "default", startKey: jakartaKey(now), dailyTarget: DAILY_TARGET_DEFAULT },
  });
}

export async function setContest(input: {
  startKey?: string;
  endKey?: string | null;
  dailyTarget?: number;
  weekdaysOnly?: boolean;
  visible?: boolean;
}) {
  await getContest();
  const data: Record<string, unknown> = {};
  if (input.startKey !== undefined) {
    if (!isValidDayKey(input.startKey)) throw new AppError("BAD_DATE", "Tanggal mulai tidak sah", 400);
    data.startKey = input.startKey;
  }
  if (input.endKey !== undefined) {
    const v = (input.endKey ?? "").trim();
    if (v && !isValidDayKey(v)) throw new AppError("BAD_DATE", "Tanggal akhir tidak sah", 400);
    data.endKey = v;
  }
  if (input.dailyTarget !== undefined) data.dailyTarget = clampTarget(input.dailyTarget);
  if (input.weekdaysOnly !== undefined) data.weekdaysOnly = Boolean(input.weekdaysOnly);
  if (input.visible !== undefined) data.visible = Boolean(input.visible);
  return prisma.teamContest.update({ where: { id: "default" }, data });
}

/** Bersihkan & validasi nama tim. */
function cleanTeamName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, TEAM_NAME_MAX);
  if (name.length < 2) throw new AppError("TEAM_NAME", "Nama kelompok minimal 2 karakter", 400);
  return name;
}

export type TeamInput = {
  name: string;
  emoji?: string;
  color?: string;
  dailyTarget?: number;
  reward?: number;
  penalty?: number;
  prize?: string;
  punishment?: string;
  active?: boolean;
};

export async function createTeam(input: TeamInput) {
  const name = cleanTeamName(input.name);
  const dup = await prisma.team.findUnique({ where: { name } });
  if (dup) throw new AppError("TEAM_EXISTS", `Kelompok "${name}" sudah ada`, 409);
  return prisma.team.create({
    data: {
      name,
      emoji: (input.emoji ?? "").trim().slice(0, 8),
      color: (input.color ?? "accent").trim().slice(0, 20) || "accent",
      dailyTarget: input.dailyTarget === undefined ? 0 : clampTarget(input.dailyTarget),
      reward: input.reward === undefined ? REWARD_DEFAULT : clampPoints(input.reward),
      penalty: input.penalty === undefined ? PENALTY_DEFAULT : clampPoints(input.penalty),
      prize: (input.prize ?? "").slice(0, TEAM_NOTE_MAX),
      punishment: (input.punishment ?? "").slice(0, TEAM_NOTE_MAX),
      active: input.active ?? true,
    },
  });
}

export async function updateTeam(id: string, input: Partial<TeamInput>) {
  const team = await prisma.team.findUnique({ where: { id } });
  if (!team) throw new AppError("NOT_FOUND", "Kelompok tidak ditemukan", 404);

  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = cleanTeamName(input.name);
    if (name !== team.name) {
      const dup = await prisma.team.findUnique({ where: { name } });
      if (dup) throw new AppError("TEAM_EXISTS", `Kelompok "${name}" sudah ada`, 409);
    }
    data.name = name;
  }
  if (input.emoji !== undefined) data.emoji = (input.emoji ?? "").trim().slice(0, 8);
  if (input.color !== undefined) data.color = (input.color ?? "accent").trim().slice(0, 20) || "accent";
  if (input.dailyTarget !== undefined)
    // 0 = ikut target global. clampTarget akan mengubah 0 jadi default, jadi
    // nilai 0 harus ditangani terpisah — kalau tidak, admin tidak bisa
    // mengembalikan tim ke target global.
    data.dailyTarget = Number(input.dailyTarget) === 0 ? 0 : clampTarget(input.dailyTarget);
  if (input.reward !== undefined) data.reward = clampPoints(input.reward);
  if (input.penalty !== undefined) data.penalty = clampPoints(input.penalty);
  if (input.prize !== undefined) data.prize = (input.prize ?? "").slice(0, TEAM_NOTE_MAX);
  if (input.punishment !== undefined) data.punishment = (input.punishment ?? "").slice(0, TEAM_NOTE_MAX);
  if (input.active !== undefined) data.active = Boolean(input.active);
  return prisma.team.update({ where: { id }, data });
}

export async function deleteTeam(id: string) {
  const team = await prisma.team.findUnique({ where: { id } });
  if (!team) throw new AppError("NOT_FOUND", "Kelompok tidak ditemukan", 404);
  // Hapus tim = bubar. Anggota tidak dihapus, hanya dilepas dari tim
  // (cascade TeamMember). Riwayat bacaan mereka tidak tersentuh.
  await prisma.team.delete({ where: { id } });
  return { ok: true, name: team.name };
}

/**
 * Tempatkan satu orang ke tim. `teamId = null` = keluarkan dari tim.
 *
 * Satu orang hanya boleh di satu tim (schema: `TeamMember.userId @unique`),
 * jadi ini selalu upsert — memindahkan orang TIDAK membuat baris kedua.
 */
export async function setMemberTeam(userId: string, teamId: string | null, isLeader = false) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError("NOT_FOUND", "Pengguna tidak ditemukan", 404);

  if (!teamId) {
    await prisma.teamMember.deleteMany({ where: { userId } });
    return { ok: true, userId, teamId: null };
  }

  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (!team) throw new AppError("NOT_FOUND", "Kelompok tidak ditemukan", 404);

  await prisma.teamMember.upsert({
    where: { userId },
    create: { userId, teamId, isLeader },
    update: { teamId, isLeader },
  });
  return { ok: true, userId, teamId };
}

/** Tempatkan banyak orang sekaligus ke satu tim (satu transaksi). */
export async function setManyMembers(teamId: string, userIds: string[]) {
  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (!team) throw new AppError("NOT_FOUND", "Kelompok tidak ditemukan", 404);
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return { ok: true, moved: 0 };

  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true } });
  const known = new Set(users.map((u) => u.id));
  const valid = unique.filter((id) => known.has(id));

  await prisma.$transaction(
    valid.map((userId) =>
      prisma.teamMember.upsert({
        where: { userId },
        create: { userId, teamId },
        update: { teamId },
      }),
    ),
  );
  return { ok: true, moved: valid.length, skipped: unique.length - valid.length };
}

/** Atur target satu tim untuk satu tanggal (atau libur). */
export async function setDayTarget(input: {
  teamId: string;
  dayKey: string;
  target?: number;
  offDay?: boolean;
  note?: string;
}) {
  if (!isValidDayKey(input.dayKey)) throw new AppError("BAD_DATE", "Tanggal tidak sah", 400);
  const team = await prisma.team.findUnique({ where: { id: input.teamId } });
  if (!team) throw new AppError("NOT_FOUND", "Kelompok tidak ditemukan", 404);
  const target = input.target === undefined ? undefined : clampTarget(input.target);
  return prisma.teamDayTarget.upsert({
    where: { teamId_dayKey: { teamId: input.teamId, dayKey: input.dayKey } },
    create: {
      teamId: input.teamId,
      dayKey: input.dayKey,
      target: target ?? (team.dailyTarget > 0 ? team.dailyTarget : DAILY_TARGET_DEFAULT),
      offDay: Boolean(input.offDay),
      note: (input.note ?? "").slice(0, TEAM_NOTE_MAX),
    },
    update: {
      ...(target !== undefined ? { target } : {}),
      ...(input.offDay !== undefined ? { offDay: Boolean(input.offDay) } : {}),
      ...(input.note !== undefined ? { note: (input.note ?? "").slice(0, TEAM_NOTE_MAX) } : {}),
    },
  });
}

/**
 * Data mentah yang dibutuhkan papan lomba.
 *
 * Halaman per (orang, tanggal) diambil langsung dari `ReadingLog` — sumber
 * kebenaran yang sama dengan dashboard. Tidak ada tabel poin terpisah, jadi
 * koreksi bacaan otomatis mengoreksi skor tim.
 */
async function rawContestData(startKey: string) {
  const [teams, members, logs, dayTargets, contest] = await Promise.all([
    prisma.team.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.teamMember.findMany({
      // Anggota yang sudah nonaktif (keluar dari Zaneva) tidak ikut dinilai di
      // papan lomba: kalau ikut, timnya dihukum "bolong" setiap hari gara-gara
      // orang yang memang sudah tidak di kantor. Barisnya tetap ada di DB.
      where: { user: { active: true } },
      include: { user: { select: { id: true, name: true, phone: true } } },
    }),
    prisma.readingLog.findMany({
      where: { dayKey: { gte: startKey } },
      select: { userId: true, dayKey: true, pagesRead: true },
    }),
    prisma.teamDayTarget.findMany({ where: { dayKey: { gte: startKey } } }),
    getContest(),
  ]);

  const pagesByUserDay = new Map<string, number>();
  for (const l of logs) {
    // Satu orang bisa membaca beberapa buku di hari yang sama — halamannya
    // dijumlahkan. Itu definisi "target harian", bukan per buku.
    const key = `${l.userId}:${l.dayKey}`;
    pagesByUserDay.set(key, (pagesByUserDay.get(key) ?? 0) + l.pagesRead);
  }
  return { teams, members, dayTargets, contest, pagesByUserDay };
}

/**
 * Papan lomba lengkap: semua tim dinilai dengan tanggal & kebijakan yang SAMA.
 *
 * `todayKey` bisa dikirim untuk pengujian; default tanggal WIB sekarang.
 */
export async function getContestBoard(now = new Date(), todayKey?: string) {
  const contest = await getContest(now);
  const today = todayKey ?? jakartaKey(now);
  const days = contestDays({
    startKey: contest.startKey,
    endKey: contest.endKey,
    todayKey: today,
    weekdaysOnly: contest.weekdaysOnly,
  });

  const { teams, members, dayTargets, pagesByUserDay } = await rawContestData(contest.startKey);

  const membersByTeam = new Map<string, typeof members>();
  for (const m of members) {
    const arr = membersByTeam.get(m.teamId);
    if (arr) arr.push(m);
    else membersByTeam.set(m.teamId, [m]);
  }

  const targetsByTeam = new Map<string, typeof dayTargets>();
  for (const t of dayTargets) {
    const arr = targetsByTeam.get(t.teamId);
    if (arr) arr.push(t);
    else targetsByTeam.set(t.teamId, [t]);
  }

  const scores: TeamScore[] = teams
    .filter((t) => t.active)
    .map((team) => {
      const list = membersByTeam.get(team.id) ?? [];
      const overrides = targetsByTeam.get(team.id) ?? [];

      // Target per tanggal = override admin kalau ada, kalau tidak target tim
      // (yang jatuh ke target global kalau tim tidak mengatur).
      const baseTarget = effectiveTarget(team.dailyTarget, contest.dailyTarget);
      const targetByDay = new Map<string, number>();
      const offDays = new Set<string>();
      for (const o of overrides) {
        targetByDay.set(o.dayKey, o.target > 0 ? o.target : baseTarget);
        if (o.offDay) offDays.add(o.dayKey);
      }

      // `scoreTeam` menerima SATU target untuk seluruh periode. Tim yang
      // mengubah target di tengah lomba butuh penilaian per tanggal, jadi kita
      // menilai per hari lalu menjumlahkan — target harian tetap dihormati.
      const dayVerdicts = days.map((dayKey) =>
        scoreTeam({
          teamId: team.id,
          name: team.name,
          emoji: team.emoji,
          color: team.color,
          prize: team.prize,
          punishment: team.punishment,
          members: list.map((m) => ({
            userId: m.userId,
            name: label(m.user.name, m.user.phone),
            isLeader: m.isLeader,
          })),
          pagesByUserDay,
          offDays,
          days: [dayKey],
          target: targetByDay.get(dayKey) ?? baseTarget,
          reward: team.reward,
          penalty: team.penalty,
        }),
      );

      const merged: TeamScore = {
        teamId: team.id,
        name: team.name,
        emoji: team.emoji,
        color: team.color,
        prize: team.prize,
        punishment: team.punishment,
        members: list.map((m) => ({
          userId: m.userId,
          name: label(m.user.name, m.user.phone),
          isLeader: m.isLeader,
        })),
        points: dayVerdicts.reduce((s, d) => s + d.points, 0),
        daysLolos: dayVerdicts.reduce((s, d) => s + d.daysLolos, 0),
        daysBolong: dayVerdicts.reduce((s, d) => s + d.daysBolong, 0),
        totalPages: dayVerdicts.reduce((s, d) => s + d.totalPages, 0),
        days: dayVerdicts.flatMap((d) => d.days),
        pelanggar: [],
      };
      // Pelanggar dihitung ulang dari seluruh hari, bukan per hari.
      const bolongByUser = new Map<string, number>();
      for (const d of merged.days)
        for (const m of d.members)
          if (m.status === "BOLONG") bolongByUser.set(m.userId, (bolongByUser.get(m.userId) ?? 0) + 1);
      merged.pelanggar = merged.members
        .map((m) => ({ userId: m.userId, name: m.name, bolong: bolongByUser.get(m.userId) ?? 0 }))
        .filter((p) => p.bolong > 0)
        .sort((a, b) => b.bolong - a.bolong || a.name.localeCompare(b.name));
      return merged;
    });

  return {
    contest,
    todayKey: today,
    days,
    teams: rankTeams(scores),
    // Siapa yang belum masuk tim — supaya admin bisa langsung menempatkan.
    unassigned: await prisma.user.findMany({
      // Hanya orang aktif yang perlu ditempatkan; akun nonaktif jangan muncul
      // sebagai "belum masuk tim" terus-menerus.
      where: { active: true, teamMember: { is: null } },
      select: { id: true, name: true, phone: true },
      orderBy: { name: "asc" },
    }),
  };
}

/**
 * Ringkasan untuk satu orang: tim saya, posisi tim, dan kondisi saya hari ini.
 * Dipakai Beranda & halaman /kelompok.
 */
export async function myTeamStatus(userId: string, now = new Date()) {
  const me = await prisma.teamMember.findUnique({
    where: { userId },
    include: { team: true },
  });
  if (!me || !me.team.active) return null;

  const board = await getContestBoard(now);
  const mine = board.teams.find((t) => t.teamId === me.teamId);
  if (!mine) return null;

  const todayVerdict = mine.days.find((d) => d.dayKey === board.todayKey) ?? null;
  const myToday = todayVerdict?.members.find((m) => m.userId === userId) ?? null;

  return {
    team: { ...mine, rank: mine.rank },
    contest: board.contest,
    isLeader: me.isLeader,
    today: myToday,
    /** Tim saya hari ini lolos? null = hari ini tidak dinilai (libur/belum mulai). */
    teamTodayStatus: todayVerdict?.status ?? null,
    rank: mine.rank,
    totalTeams: board.teams.length,
  };
}

/** Daftar tim ringkas untuk dropdown admin. */
export async function listTeams() {
  const teams = await prisma.team.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { _count: { select: { members: true } } },
  });
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    emoji: t.emoji,
    color: t.color,
    active: t.active,
    dailyTarget: t.dailyTarget,
    reward: t.reward,
    penalty: t.penalty,
    prize: t.prize,
    punishment: t.punishment,
    members: t._count.members,
  }));
}

/** Anggota satu tim (untuk halaman detail admin). */
export async function teamMembers(teamId: string) {
  const rows = await prisma.teamMember.findMany({
    where: { teamId },
    include: { user: { select: { id: true, name: true, phone: true, role: true } } },
    orderBy: [{ isLeader: "desc" }, { user: { name: "asc" } }],
  });
  return rows.map((r) => ({
    userId: r.userId,
    name: label(r.user.name, r.user.phone),
    phone: r.user.phone,
    isLeader: r.isLeader,
    joinedAt: r.joinedAt,
  }));
}
