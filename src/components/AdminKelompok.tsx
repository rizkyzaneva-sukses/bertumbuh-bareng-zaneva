"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { DAILY_TARGET_MAX, DAILY_TARGET_MIN, REWARD_DEFAULT, PENALTY_DEFAULT } from "@/lib/kelompok-rules";

type TeamRow = {
  id: string;
  name: string;
  emoji: string;
  color: string;
  active: boolean;
  dailyTarget: number;
  reward: number;
  penalty: number;
  prize: string;
  punishment: string;
  members: number;
};

type UserRow = { id: string; name: string; phone: string; display?: string };

/**
 * Form buat kelompok.
 *
 * Bos: *"Tiap kelompok nanti bisa berlomba, tim yg bolong dihukum, tim yg lolos
 * kasih reward."*
 *
 * Semua isian punya nilai awal yang masuk akal (reward 10, penalti 5, target
 * ikut global) supaya admin bisa membuat tim dalam 2 detik — tanpa mengisi
 * delapan kolom kosong. Hukuman & hadiah berupa teks bebas karena Bos yang
 * menentukan bentuknya, bukan sistem.
 */
export function BuatKelompok({ globalTarget }: { globalTarget: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [target, setTarget] = useState(0); // 0 = ikut target global
  const [reward, setReward] = useState(REWARD_DEFAULT);
  const [penalty, setPenalty] = useState(PENALTY_DEFAULT);
  const [prize, setPrize] = useState("");
  const [punishment, setPunishment] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await api("/api/admin/kelompok", "POST", {
      name,
      emoji,
      dailyTarget: target,
      reward,
      penalty,
      prize,
      punishment,
    });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, t: r.error ?? "Gagal membuat kelompok" });
    setMsg({ ok: true, t: `Kelompok "${name}" dibuat.` });
    setName("");
    setEmoji("");
    setPrize("");
    setPunishment("");
    setOpen(false);
    router.refresh();
  }

  if (!open)
    return (
      <div className="card">
        <div className="row between">
          <div>
            <h2 style={{ margin: 0 }}>Buat kelompok</h2>
            <p className="muted small" style={{ margin: "2px 0 0" }}>
              Tim berlomba per hari: semua anggota penuhi target = tim lolos.
            </p>
          </div>
          <button className="btn sm" onClick={() => setOpen(true)} data-testid="buka-buat-kelompok">
            + Kelompok
          </button>
        </div>
        {msg && <div className={msg.ok ? "ok" : "err"} role="status" style={{ marginTop: 8 }}>{msg.t}</div>}
      </div>
    );

  return (
    <form className="card" onSubmit={submit} data-testid="form-buat-kelompok">
      <h2>Buat kelompok</h2>
      <div className="field">
        <label htmlFor="team-name">Nama kelompok</label>
        <input
          id="team-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="mis. Garuda / Elang / Tim Pagi"
          required
          data-testid="team-name"
        />
      </div>
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <div className="field" style={{ width: 90, flex: "none" }}>
          <label htmlFor="team-emoji">Emoji</label>
          <input id="team-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🔥" maxLength={8} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: 120 }}>
          <label htmlFor="team-target">Target harian</label>
          <select id="team-target" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            <option value={0}>Ikut global ({globalTarget} hlm)</option>
            {[5, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n} halaman/orang
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <div className="field" style={{ flex: 1, minWidth: 110 }}>
          <label htmlFor="team-reward">Poin hadiah</label>
          <input
            id="team-reward"
            type="number"
            inputMode="numeric"
            min={0}
            max={1000}
            value={reward}
            onChange={(e) => setReward(Math.trunc(Number(e.target.value)) || 0)}
          />
          <span className="small muted">kalau semua anggota penuh</span>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 110 }}>
          <label htmlFor="team-penalty">Poin hukuman</label>
          <input
            id="team-penalty"
            type="number"
            inputMode="numeric"
            min={0}
            max={1000}
            value={penalty}
            onChange={(e) => setPenalty(Math.trunc(Number(e.target.value)) || 0)}
          />
          <span className="small muted">per orang yang bolong</span>
        </div>
      </div>
      <div className="field">
        <label htmlFor="team-prize">Hadiah (teks bebas)</label>
        <input
          id="team-prize"
          value={prize}
          onChange={(e) => setPrize(e.target.value)}
          placeholder="mis. Makan siang ditraktir Bos"
          maxLength={200}
        />
      </div>
      <div className="field">
        <label htmlFor="team-punishment">Hukuman (teks bebas)</label>
        <input
          id="team-punishment"
          value={punishment}
          onChange={(e) => setPunishment(e.target.value)}
          placeholder="mis. Cuci mobil kantor / traktir kopi tim lain"
          maxLength={200}
        />
      </div>
      <p className="muted small" style={{ marginTop: -4 }}>
        Hukuman dikenakan <b>per orang yang bolong</b>, jadi satu orang mangkir langsung terasa di poin tim.
        Target {DAILY_TARGET_MIN}–{DAILY_TARGET_MAX} halaman.
      </p>
      {msg && <div className={msg.ok ? "ok" : "err"} role="status">{msg.t}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" type="submit" disabled={busy || name.trim().length < 2}>
          {busy ? "Menyimpan…" : "Simpan kelompok"}
        </button>
        <button className="btn ghost" type="button" onClick={() => setOpen(false)} disabled={busy}>
          Batal
        </button>
      </div>
    </form>
  );
}

/** Atur anggota satu tim: pindahkan banyak orang sekaligus. */
export function AturAnggota({
  teams,
  unassigned,
  current,
}: {
  teams: TeamRow[];
  unassigned: UserRow[];
  current: Record<string, string | null>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [pilih, setPilih] = useState<Record<string, string>>({});

  async function pindah(userId: string, teamId: string) {
    setBusy(userId);
    setMsg(null);
    const r = await api("/api/admin/kelompok/anggota", "POST", {
      teamId,
      userId,
      ...(teamId === "" ? { remove: true } : {}),
    });
    setBusy("");
    if (!r.ok) return setMsg({ ok: false, t: r.error ?? "Gagal memindahkan" });
    setMsg({ ok: true, t: teamId ? "Anggota dipindahkan." : "Anggota dikeluarkan dari tim." });
    setPilih((p) => {
      const n = { ...p };
      delete n[userId];
      return n;
    });
    router.refresh();
  }

  async function pindahBanyak() {
    const perTeam = new Map<string, string[]>();
    for (const [userId, teamId] of Object.entries(pilih)) {
      if (!teamId) continue;
      const arr = perTeam.get(teamId);
      if (arr) arr.push(userId);
      else perTeam.set(teamId, [userId]);
    }
    if (perTeam.size === 0) return;
    setBusy("bulk");
    setMsg(null);
    let moved = 0;
    for (const [teamId, ids] of perTeam) {
      const r = await api<{ moved: number }>("/api/admin/kelompok/anggota", "POST", { teamId, userIds: ids });
      if (!r.ok) {
        setBusy("");
        return setMsg({ ok: false, t: r.error ?? "Gagal memindahkan" });
      }
      moved += r.moved ?? 0;
    }
    setBusy("");
    setPilih({});
    setMsg({ ok: true, t: `${moved} anggota ditempatkan.` });
    router.refresh();
  }

  const belum = unassigned.length;
  const jumlahPilih = Object.values(pilih).filter(Boolean).length;

  return (
    <div className="card" data-testid="atur-anggota">
      <h2>Atur anggota</h2>
      <p className="muted small" style={{ marginTop: -4 }}>
        Satu orang hanya boleh di <b>satu</b> kelompok. Kalau dipindah, tim lama otomatis kehilangan dia —
        riwayat bacaan tidak berubah.
        {belum > 0 ? ` ${belum} orang belum masuk tim.` : " Semua orang sudah masuk tim."}
      </p>

      {unassigned.length > 0 && (
        <>
          <h3 style={{ marginBottom: 4 }}>Belum masuk tim ({unassigned.length})</h3>
          <ul className="list" data-testid="daftar-belum">
            {unassigned.map((u) => (
              <li key={u.id} className="row between" style={{ gap: 8 }}>
                <span style={{ flex: 1, minWidth: 100 }}>
                  {u.name?.trim() || u.phone}
                </span>
                <select
                  value={pilih[u.id] ?? ""}
                  onChange={(e) => setPilih((p) => ({ ...p, [u.id]: e.target.value }))}
                  style={{ width: "auto", minWidth: 130, flex: "none" }}
                  aria-label={`Kelompok untuk ${u.name}`}
                >
                  <option value="">— pilih —</option>
                  {teams
                    .filter((t) => t.active)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.emoji} {t.name}
                      </option>
                    ))}
                </select>
                <button
                  className="btn sm"
                  type="button"
                  disabled={!pilih[u.id] || busy === u.id}
                  onClick={() => pilih[u.id] && pindah(u.id, pilih[u.id])}
                >
                  {busy === u.id ? "…" : "Masukkan"}
                </button>
              </li>
            ))}
          </ul>
          {jumlahPilih > 1 && (
            <button className="btn sm soft" style={{ marginTop: 8 }} onClick={pindahBanyak} disabled={busy === "bulk"}>
              {busy === "bulk" ? "Memindahkan…" : `Tempatkan ${jumlahPilih} orang sekaligus`}
            </button>
          )}
        </>
      )}

      {teams
        .filter((t) => t.members > 0)
        .map((t) => (
          <details key={t.id} style={{ marginTop: 10 }}>
            <summary>
              {t.emoji} {t.name} — {t.members} anggota
            </summary>
            <div className="inner">
              <p className="muted small" style={{ margin: "0 0 8px" }}>
                Untuk mengeluarkan anggota dari tim ini, tekan tombolnya di daftar bawah.
              </p>
              <DaftarAnggota teamId={t.id} teams={teams} onMove={pindah} busy={busy} current={current} />
            </div>
          </details>
        ))}

      {msg && <div className={msg.ok ? "ok" : "err"} role="status" style={{ marginTop: 8 }}>{msg.t}</div>}
    </div>
  );
}

/** Daftar anggota per tim — dimuat saat <details> dibuka supaya halaman ringan. */
function DaftarAnggota({
  teamId,
  teams,
  onMove,
  busy,
  current,
}: {
  teamId: string;
  teams: TeamRow[];
  onMove: (userId: string, teamId: string) => void;
  busy: string;
  current: Record<string, string | null>;
}) {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [loading, setLoading] = useState(false);

  async function muat() {
    if (rows || loading) return;
    setLoading(true);
    const r = await api<{ members: UserRow[] }>(`/api/admin/kelompok/anggota?teamId=${encodeURIComponent(teamId)}`, "GET");
    setLoading(false);
    if (r.ok) setRows(r.members ?? []);
    else setRows([]);
  }

  return (
    <details onToggle={muat as never} style={{ border: 0, margin: 0, boxShadow: "none" }}>
      <summary style={{ padding: "6px 0", fontSize: ".9rem" }}>Lihat anggota</summary>
      <div className="inner" style={{ padding: 0 }}>
        {loading && <p className="muted small">Memuat…</p>}
        {rows && rows.length === 0 && <p className="muted small">Belum ada anggota.</p>}
        {rows && rows.length > 0 && (
          <ul className="list">
            {rows.map((u) => (
              <li key={u.id} className="row between" style={{ gap: 8 }}>
                <span style={{ flex: 1, minWidth: 100 }}>{u.name?.trim() || u.phone}</span>
                <select
                  value={current[u.id] ?? teamId}
                  onChange={(e) => onMove(u.id, e.target.value)}
                  style={{ width: "auto", minWidth: 120, flex: "none" }}
                  disabled={busy === u.id}
                  aria-label={`Pindahkan ${u.name}`}
                >
                  {teams
                    .filter((t) => t.active)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.emoji} {t.name}
                      </option>
                    ))}
                  <option value="">— keluarkan —</option>
                </select>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

/** Pengaturan lomba global: tanggal mulai, target default, hari kerja saja. */
export function AturLomba({
  awal,
}: {
  awal: { startKey: string; endKey: string; dailyTarget: number; weekdaysOnly: boolean; visible: boolean };
}) {
  const router = useRouter();
  const [startKey, setStartKey] = useState(awal.startKey);
  const [endKey, setEndKey] = useState(awal.endKey);
  const [target, setTarget] = useState(awal.dailyTarget);
  const [weekdays, setWeekdays] = useState(awal.weekdaysOnly);
  const [visible, setVisible] = useState(awal.visible);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const berubah =
    startKey !== awal.startKey ||
    endKey !== awal.endKey ||
    target !== awal.dailyTarget ||
    weekdays !== awal.weekdaysOnly ||
    visible !== awal.visible;

  async function simpan() {
    setBusy(true);
    setMsg(null);
    const r = await api("/api/admin/kelompok", "PUT", {
      startKey,
      endKey: endKey || null,
      dailyTarget: target,
      weekdaysOnly: weekdays,
      visible,
    });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, t: r.error ?? "Gagal menyimpan" });
    setMsg({ ok: true, t: "Pengaturan lomba tersimpan." });
    router.refresh();
  }

  return (
    <div className="card" data-testid="atur-lomba">
      <h2>Aturan lomba</h2>
      <p className="muted small" style={{ marginTop: -4 }}>
        Tanggal sebelum <b>mulai</b> tidak dinilai — jadi kelompok yang baru dibentuk tidak langsung
        terlihat bolong. Tanggal setelah hari ini juga tidak dinilai.
      </p>
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <div className="field" style={{ flex: 1, minWidth: 130 }}>
          <label htmlFor="lomba-mulai">Mulai</label>
          <input id="lomba-mulai" type="date" value={startKey} onChange={(e) => setStartKey(e.target.value)} />
        </div>
        <div className="field" style={{ flex: 1, minWidth: 130 }}>
          <label htmlFor="lomba-akhir">Selesai (opsional)</label>
          <input id="lomba-akhir" type="date" value={endKey} onChange={(e) => setEndKey(e.target.value)} />
        </div>
      </div>
      <div className="field" style={{ maxWidth: 200 }}>
        <label htmlFor="lomba-target">Target harian global</label>
        <input
          id="lomba-target"
          type="number"
          inputMode="numeric"
          min={DAILY_TARGET_MIN}
          max={DAILY_TARGET_MAX}
          value={target}
          onChange={(e) => setTarget(Math.trunc(Number(e.target.value)) || DAILY_TARGET_MIN)}
        />
        <span className="small muted">halaman per orang per hari</span>
      </div>
      <label className="row" style={{ gap: 8, fontWeight: 400, marginBottom: 8 }}>
        <input
          type="checkbox"
          checked={weekdays}
          onChange={(e) => setWeekdays(e.target.checked)}
          style={{ width: 20, minHeight: 20, flex: "none" }}
        />
        <span>Hanya hari kerja — Ahad libur, tidak dihitung bolong</span>
      </label>
      <label className="row" style={{ gap: 8, fontWeight: 400, marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={visible}
          onChange={(e) => setVisible(e.target.checked)}
          style={{ width: 20, minHeight: 20, flex: "none" }}
        />
        <span>Tampilkan papan lomba ke semua anggota</span>
      </label>
      {msg && <div className={msg.ok ? "ok" : "err"} role="status">{msg.t}</div>}
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" onClick={simpan} disabled={busy || !berubah}>
          {busy ? "…" : berubah ? "Simpan aturan" : "Tersimpan"}
        </button>
        {berubah && (
          <button
            className="btn ghost"
            disabled={busy}
            onClick={() => {
              setStartKey(awal.startKey);
              setEndKey(awal.endKey);
              setTarget(awal.dailyTarget);
              setWeekdays(awal.weekdaysOnly);
              setVisible(awal.visible);
              setMsg(null);
            }}
          >
            Batal
          </button>
        )}
      </div>
    </div>
  );
}
