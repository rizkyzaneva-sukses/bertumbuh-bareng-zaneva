import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getContestBoard, myTeamStatus } from "@/lib/kelompok";
import { formatTanggalPendek } from "@/lib/dates";
import { displayPhone } from "@/lib/phone";
import { Stat } from "@/components/ui";

export const metadata = { title: "Kelompok & Lomba" };
export const dynamic = "force-dynamic";

/**
 * PAPAN LOMBA KELOMPOK — halaman anggota.
 *
 * Bos: *"Tiap kelompok nanti bisa berlomba, tim yg bolong dihukum, tim yg lolos
 * kasih reward."*
 *
 * Halaman ini menjawab tiga pertanyaan dalam satu layar:
 *  1. Tim saya posisi berapa?
 *  2. Hari ini saya sudah penuhi target belum?
 *  3. Tim mana yang bolong hari ini — dan siapa orangnya?
 *
 * Yang TIDAK ditampilkan: hukuman detail per orang di depan umum. Nama
 * pelanggar memang tampil (itu inti tekanan sosialnya), tapi teks hukumannya
 * hanya di kartu tim — bukan daftar aib.
 */
export default async function KelompokPage() {
  const user = await requireUser();
  const board = await getContestBoard();
  const mine = await myTeamStatus(user.id);
  const isAdmin = user.role === "ADMIN";

  // Papan lomba bisa ditutup admin. Anggota biasa yang belum punya tim juga
  // tetap bisa lihat (biar tahu lomba sedang berjalan dan minta didaftarkan).
  const bolehLihat = board.contest.visible || isAdmin;

  if (!bolehLihat) {
    return (
      <>
        <h1>Kelompok &amp; Lomba</h1>
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Papan lomba sedang ditutup oleh admin. Kamu tetap bisa mencatat bacaan seperti biasa.
          </p>
        </div>
      </>
    );
  }

  const today = board.todayKey;

  return (
    <>
      <h1>Kelompok &amp; Lomba 🏁</h1>
      <p className="muted">
        {board.teams.length === 0
          ? "Belum ada kelompok. Admin belum membentuk tim."
          : `Periode ${formatTanggalPendek(board.contest.startKey)}${
              board.contest.endKey ? ` – ${formatTanggalPendek(board.contest.endKey)}` : " – sekarang"
            } · target ${board.contest.dailyTarget} halaman/orang/hari`}
      </p>

      {/* ── Kartu tim saya — paling atas, ini yang dicari tiap hari ── */}
      {mine ? (
        <div className="card" data-testid="tim-saya">
          <div className="row between" style={{ alignItems: "flex-start" }}>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0 }}>
                {mine.team.emoji ? `${mine.team.emoji} ` : ""}
                {mine.team.name}
              </h2>
              <p className="muted small" style={{ margin: "2px 0 0" }}>
                {mine.team.members.length} anggota
                {mine.isLeader ? " · kamu kapten" : ""} · peringkat {mine.rank} dari {mine.totalTeams}
              </p>
            </div>
            <span className={`chip ${mine.team.points >= 0 ? "green" : "red"}`} style={{ flex: "none" }}>
              {mine.team.points >= 0 ? "+" : ""}
              {mine.team.points} poin
            </span>
          </div>

          {/* Kondisi SAYA hari ini — satu angka yang paling penting. */}
          {mine.today && (
            <div
              className={`hint`}
              style={{
                marginTop: 10,
                background:
                  mine.today.status === "LOLOS"
                    ? "var(--green-soft)"
                    : mine.today.status === "LIBUR"
                      ? "var(--bg2)"
                      : "var(--red-soft)",
                color:
                  mine.today.status === "LOLOS"
                    ? "var(--green)"
                    : mine.today.status === "LIBUR"
                      ? "var(--muted)"
                      : "var(--red)",
              }}
              data-testid="kondisi-saya"
            >
              {mine.today.status === "LOLOS" ? (
                <>
                  ✅ Hari ini kamu <b>lolos</b> — {mine.today.pages}/{mine.today.target} halaman.
                  Pertahankan, tim kamu bergantung pada ini.
                </>
              ) : mine.today.status === "LIBUR" ? (
                <>🌴 Hari ini tim kamu libur. Tidak dinilai bolong.</>
              ) : (
                <>
                  ⚠️ Kamu <b>bolong</b> hari ini — baru {mine.today.pages}/{mine.today.target} halaman.
                  Kurang <b>{Math.abs(mine.today.gap)} halaman</b> lagi. Selama kamu bolong, tim kamu
                  tidak bisa lolos.
                </>
              )}
            </div>
          )}

          {/* Anggota + status hari ini. Ini yang membuat tekanan sosialnya jalan:
              semua orang bisa lihat siapa yang menahan tim. */}
          {mine.team.members.length > 0 && (
            <>
              <h3 style={{ marginTop: 14, marginBottom: 2 }}>Anggota tim hari ini</h3>
              <ul className="list">
                {mine.team.members.map((mem) => {
                  const v = mine.team.days.find((d) => d.dayKey === today)?.members.find((x) => x.userId === mem.userId);
                  return (
                    <li key={mem.userId} className="row between">
                      <span style={{ minWidth: 0 }}>
                        {mem.isLeader ? "👑 " : ""}
                        {mem.name}
                        {mem.userId === user.id ? " (kamu)" : ""}
                      </span>
                      {v ? (
                        <span
                          className={`chip ${v.status === "LOLOS" ? "green" : v.status === "LIBUR" ? "" : "red"}`}
                          style={{ flex: "none" }}
                        >
                          {v.status === "LOLOS" ? "✓" : v.status === "LIBUR" ? "libur" : "bolong"} {v.pages}/
                          {v.target}
                        </span>
                      ) : (
                        <span className="chip" style={{ flex: "none" }}>
                          belum dinilai
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {/* Hadiah & hukuman — kata-kata admin, bukan karangan sistem. */}
          {(mine.team.prize || mine.team.punishment) && (
            <div style={{ marginTop: 12, display: "grid", gap: 6 }}>
              {mine.team.prize && (
                <div className="small">
                  <span className={`chip green`} style={{ marginRight: 8 }}>Hadiah</span>
                  {mine.team.prize}
                </div>
              )}
              {mine.team.punishment && (
                <div className="small">
                  <span className={`chip red`} style={{ marginRight: 8 }}>Hukuman</span>
                  {mine.team.punishment}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <h2>Kamu belum masuk kelompok</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Lomba berjalan per kelompok. Minta admin memasukkan kamu ke salah satu tim — bacaanmu tetap
            tercatat seperti biasa, jadi tidak ada yang hilang.
          </p>
        </div>
      )}

      {/* ── Papan lomba antar tim ── */}
      {board.teams.length > 0 && (
        <>
          <h2>Papan lomba</h2>
          <p className="muted small" style={{ marginTop: -6 }}>
            Poin dari {board.days.length} hari yang sudah berjalan. <b>Lolos</b> = semua anggota
            mencapai target; <b>bolong</b> = ada anggota yang kurang.
          </p>
          <div style={{ display: "grid", gap: 10 }}>
            {board.teams.map((t) => {
              const todayV = t.days.find((d) => d.dayKey === today);
              return (
                <div className="card" key={t.teamId} style={{ margin: 0 }} data-testid="baris-tim">
                  <div className="row between">
                    <div className="row" style={{ gap: 10, minWidth: 0 }}>
                      <span className={`rank r${t.rank}`}>{t.rank}</span>
                      <div style={{ minWidth: 0 }}>
                        <b>
                          {t.emoji ? `${t.emoji} ` : ""}
                          {t.name}
                        </b>
                        <div className="small muted">
                          {t.members.length} anggota · {t.totalPages} hlm
                          {todayV && todayV.status !== "KOSONG"
                            ? ` · hari ini ${
                                todayV.status === "LIBUR"
                                  ? "libur"
                                  : todayV.status === "LOLOS"
                                    ? "lolos ✓"
                                    : `bolong (${todayV.bolong})`
                              }`
                            : ""}
                        </div>
                      </div>
                    </div>
                    <span className={`chip ${t.points > 0 ? "green" : t.points < 0 ? "red" : ""}`} style={{ flex: "none" }}>
                      {t.points > 0 ? "+" : ""}
                      {t.points}
                    </span>
                  </div>

                  {/* Siapa yang bolong — sengaja ditampilkan, bukan disembunyikan. */}
                  {t.pelanggar.length > 0 && (
                    <div className="small muted" style={{ marginTop: 6 }}>
                      Bolong terbanyak:{" "}
                      {t.pelanggar
                        .slice(0, 3)
                        .map((p) => `${p.name} (${p.bolong}×)`)
                        .join(", ")}
                      {t.pelanggar.length > 3 ? `, +${t.pelanggar.length - 3} lainnya` : ""}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* ── Rekap per hari tim saya — supaya bisa ditelusuri, bukan cuma angka akhir ── */}
      {mine && mine.team.days.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary>Rekap harian {mine.team.name} ({mine.team.days.length} hari)</summary>
          <div className="inner">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Halaman</th>
                    <th>Status</th>
                    <th>Poin</th>
                  </tr>
                </thead>
                <tbody>
                  {[...mine.team.days].reverse().map((d) => (
                    <tr key={d.dayKey}>
                      <td>{formatTanggalPendek(d.dayKey)}</td>
                      <td>
                        {d.totalPages}/{d.target * Math.max(1, d.members.length)}
                      </td>
                      <td>
                        <span
                          className={`chip ${d.status === "LOLOS" ? "green" : d.status === "LIBUR" ? "" : "red"}`}
                        >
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
      )}

      {isAdmin && (
        <p className="small" style={{ marginTop: 14 }}>
          <Link href="/admin/kelompok">⚙️ Atur kelompok, target, hadiah &amp; hukuman</Link>
        </p>
      )}
    </>
  );
}
