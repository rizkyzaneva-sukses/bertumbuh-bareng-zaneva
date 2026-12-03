import { z } from "zod";
import { handler, json } from "@/lib/http";
import { deleteTeam, setDayTarget, setManyMembers, setMemberTeam, teamMembers } from "@/lib/kelompok";

const MemberBody = z.object({
  teamId: z.string().min(1),
  /** Satu orang: `userId`. Banyak orang: `userIds`. */
  userId: z.string().min(1).optional(),
  userIds: z.array(z.string().min(1)).optional(),
  /** `null` = keluarkan orang dari timnya. */
  remove: z.boolean().optional(),
  isLeader: z.boolean().optional(),
});

const DayBody = z.object({
  teamId: z.string().min(1),
  dayKey: z.string().length(10),
  target: z.number().int().min(1).max(100).optional(),
  offDay: z.boolean().optional(),
  note: z.string().max(200).optional(),
});

/** Anggota satu tim. */
export const GET = handler({ admin: true }, async (req) => {
  const teamId = new URL(req.url).searchParams.get("teamId") ?? "";
  if (!teamId) return json({ ok: false, error: "teamId wajib" }, 400);
  return json({ ok: true, members: await teamMembers(teamId) });
});

/** Tempatkan / pindahkan / keluarkan anggota. */
export const POST = handler({ admin: true }, async (req) => {
  const body = MemberBody.parse(await req.json());
  if (body.remove && body.userId) {
    const r = await setMemberTeam(body.userId, null);
    return json({ ...r, ok: true });
  }
  if (body.userIds && body.userIds.length > 0) {
    const r = await setManyMembers(body.teamId, body.userIds);
    return json({ ...r, ok: true });
  }
  if (!body.userId) return json({ ok: false, error: "userId atau userIds wajib" }, 400);
  const r = await setMemberTeam(body.userId, body.teamId, body.isLeader ?? false);
  return json({ ...r, ok: true });
});

/** Target harian / hari libur untuk satu tim pada satu tanggal. */
export const PATCH = handler({ admin: true }, async (req) => {
  const body = DayBody.parse(await req.json());
  const row = await setDayTarget(body);
  return json({ ok: true, row });
});

/** Bubarkan tim (anggota dilepas, riwayat baca tidak tersentuh). */
export const DELETE = handler({ admin: true }, async (req) => {
  const teamId = new URL(req.url).searchParams.get("teamId") ?? "";
  if (!teamId) return json({ ok: false, error: "teamId wajib" }, 400);
  return json({ ...(await deleteTeam(teamId)), ok: true });
});
