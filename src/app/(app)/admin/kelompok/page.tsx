import Link from "next/link";
import { requireAdminPage } from "@/lib/auth";
import { getContestBoard, listTeams } from "@/lib/kelompok";
import { formatTanggalPendek } from "@/lib/dates";
import { BuatKelompok, AturAnggota, AturLomba } from "@/components/AdminKelompok";

export const metadata = { title: "Admin · Kelompok & Lomba" };
export const dynamic = "force-dynamic";

/**
 * Halaman admin untuk mengelola lomba kelompok.
 *
 * Dibagi menjadi tiga bagian yang urutannya mengikuti cara berpikir admin:
 *  1. Aturan lomba (kapan mulai, target berapa) — kebijakan dulu,
 *  2. Kelompok (buat tim, isi hadiah/hukuman),
 *  3. Anggota (siapa masuk tim mana).
 *
 * Papan lomba ditempatkan paling bawah sebagai "hasil", karena admin datang
 * ke sini untuk MENGATUR, bukan untuk melihat skor (itu halaman /kelompok).
 */
export default async function AdminKelompokPage() {
  await requireAdminPage();
  const board = await getContestBoard();
  const teams = await listTeams();

  const current: Record<string, string | null> = {};
  for (const t of board.teams) for (const m of t.members) current[m.userId] = t.teamId;

  return (
    <>
      <h2>Kelompok &amp; Lomba</h2>
      <p className="muted small" style={{ marginTop: -8 }}>
        Papan lomba anggota ada di <Link href="/kelompok">/kelompok</Link>. Poin dihitung dari catatan
        baca harian — tidak ada tabel poin terpisah, jadi koreksi bacaan otomatis mengoreksi skor.
      </p>

      <AturLomba
        awal={{
          startKey: board.contest.startKey,
          endKey: board.contest.endKey,
          dailyTarget: board.contest.dailyTarget,
          weekdaysOnly: board.contest.weekdaysOnly,
          visible: board.contest.visible,
        }}
      />

      <BuatKelompok globalTarget={board.contest.dailyTarget} />

      {teams.length > 0 && (
        <div className="card">
          <h2>Daftar kelompok ({teams.length})</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Kelompok</th>
                  <th>Anggota</th>
                  <th>Target</th>
                  <th>Hadiah</th>
                  <th>Hukuman</th>
                </tr>
              </thead>
              <tbody>
                {teams.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <b>
                        {t.emoji} {t.name}
                      </b>
                      {!t.active && <span className="chip" style={{ marginLeft: 6 }}>nonaktif</span>}
                    </td>
                    <td>{t.members}</td>
                    <td>{t.dailyTarget > 0 ? `${t.dailyTarget} hlm` : `global ${board.contest.dailyTarget}`}</td>
                    <td>+{t.reward}</td>
                    <td>−{t.penalty}/orang</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AturAnggota teams={teams} unassigned={board.unassigned} current={current} />

      {/* ── Papan lomba versi admin: tambah rincian per hari & pelanggar ── */}
      {board.teams.length > 0 && (
        <div className="card">
          <h2>Papan lomba ({board.days.length} hari dinilai)</h2>
          <p className="muted small" style={{ marginTop: -4 }}>
            {formatTanggalPendek(board.contest.startKey)} s/d {formatTanggalPendek(board.todayKey)}
            {board.contest.weekdaysOnly ? " · hanya hari kerja" : ""}
          </p>
          <ul className="list">
            {board.teams.map((t) => (
              <li key={t.teamId}>
                <div className="row between">
                  <span>
                    <span className={`rank r${t.rank}`}>{t.rank}</span>{" "}
                    <b>
                      {t.emoji} {t.name}
                    </b>
                    <div className="small muted">
                      {t.daysLolos}× lolos · {t.daysBolong}× bolong · {t.totalPages} halaman
                    </div>
                  </span>
                  <span className={`chip ${t.points > 0 ? "green" : t.points < 0 ? "red" : ""}`}>
                    {t.points > 0 ? "+" : ""}
                    {t.points}
                  </span>
                </div>
                {t.pelanggar.length > 0 && (
                  <div className="small" style={{ marginTop: 4, color: "var(--red)" }}>
                    Paling sering bolong: {t.pelanggar.map((p) => `${p.name} ${p.bolong}×`).join(" · ")}
                  </div>
                )}
                <details style={{ marginTop: 6 }}>
                  <summary style={{ padding: "6px 0", fontSize: ".85rem" }}>Rincian harian</summary>
                  <div className="inner" style={{ padding: 0 }}>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Tanggal</th>
                            <th>Total</th>
                            <th>Status</th>
                            <th>Poin</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...t.days].reverse().map((d) => (
                            <tr key={d.dayKey}>
                              <td>{formatTanggalPendek(d.dayKey)}</td>
                              <td>
                                {d.totalPages}/{d.target * Math.max(1, d.members.length)}
                              </td>
                              <td>
                                <span className={`chip ${d.status === "LOLOS" ? "green" : d.status === "LIBUR" ? "" : "red"}`}>
                                  {d.status === "LOLOS" ? "lolos" : d.status === "LIBUR" ? "libur" : `bolong ${d.bolong}`}
                                </span>
                              </td>
                              <td>{d.points > 0 ? `+${d.points}` : d.points}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
