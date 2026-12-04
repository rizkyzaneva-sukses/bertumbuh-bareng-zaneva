import { z } from "zod";
import { handler, json } from "@/lib/http";
import {
  createTeam,
  getContestBoard,
  listTeams,
  setContest,
  updateTeam,
} from "@/lib/kelompok";

const CreateBody = z.object({
  name: z.string().min(2, "Nama kelompok minimal 2 karakter").max(40),
  emoji: z.string().max(8).optional(),
  color: z.string().max(20).optional(),
  dailyTarget: z.number().int().min(0).max(100).optional(),
  reward: z.number().int().min(0).max(1000).optional(),
  penalty: z.number().int().min(0).max(1000).optional(),
  prize: z.string().max(200).optional(),
  punishment: z.string().max(200).optional(),
});

const ContestBody = z.object({
  startKey: z.string().max(10).optional(),
  endKey: z.string().max(10).nullable().optional(),
  dailyTarget: z.number().int().min(1).max(100).optional(),
  weekdaysOnly: z.boolean().optional(),
  visible: z.boolean().optional(),
});

/** Papan lomba lengkap — dipakai admin (termasuk daftar yang belum masuk tim). */
export const GET = handler({ admin: true }, async () => {
  const board = await getContestBoard();
  return json({ ok: true, ...board, teamsList: await listTeams() });
});

/** Buat kelompok baru. */
export const POST = handler({ admin: true }, async (req) => {
  const body = CreateBody.parse(await req.json());
  const team = await createTeam(body);
  return json({ ok: true, team });
});

/** Ubah kelompok (nama, target, poin, hadiah, hukuman, aktif). */
export const PATCH = handler({ admin: true }, async (req) => {
  const body = z.object({ id: z.string().min(1) }).and(z.record(z.string(), z.unknown())).parse(await req.json());
  const { id, ...rest } = body;
  const team = await updateTeam(id, rest as never);
  return json({ ok: true, team });
});

/** Atur kebijakan lomba global (tanggal mulai/akhir, target harian). */
export const PUT = handler({ admin: true }, async (req) => {
  const body = ContestBody.parse(await req.json());
  const contest = await setContest(body);
  return json({ ok: true, contest });
});
