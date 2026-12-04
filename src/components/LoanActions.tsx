"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { CONDITIONS, CONDITION_HINT, CONDITION_LABEL, type Condition } from "@/lib/conditions";

export function BorrowButton({ bookId, title, disabled, label = "Pinjam", lamaHari }: { bookId: string; title: string; disabled?: boolean; label?: string; lamaHari?: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function go() {
    const lama = lamaHari ?? 7;
    if (!confirm(`Pinjam "${title}" untuk dibawa pulang? Lama pinjam ${lama} hari kerja (Ahad tidak dihitung).`)) return;
    setBusy(true);
    setMsg(null);
    const r = await api<{ loan?: { dueDate: string } }>("/api/loans", "POST", { bookId });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error ?? "Gagal meminjam" });
    setMsg({ ok: true, text: "Berhasil dipinjam! 🎉" });
    router.refresh();
  }
  return (
    <div>
      <button className="btn sm" disabled={disabled || busy} onClick={go} data-testid="borrow">{busy ? "…" : label}</button>
      {msg && <div className={msg.ok ? "ok" : "err"} role="status">{msg.text}</div>}
    </div>
  );
}

/**
 * Tombol "Sedang baca" (di kantor — buku tetap di rak, tanpa batas waktu)
 * atau "Berhenti baca" untuk melepas dari daftar tanpa menghapus progres halaman.
 */
export function ShelfReadingButton({
  bookId,
  title,
  active,
  disabled,
  label = "Sedang baca",
  activeLabel = "Berhenti baca",
}: {
  bookId: string;
  title: string;
  active: boolean;
  disabled?: boolean;
  label?: string;
  activeLabel?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function go() {
    if (active && !confirm(`Lepas "${title}" dari daftar sedang baca? Progres halamanmu tetap tersimpan.`)) return;
    setBusy(true);
    setMsg(null);
    const r = await api("/api/progress", "POST", { bookId, reading: !active });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error ?? "Gagal memperbarui status baca" });
    setMsg({
      ok: true,
      text: active ? "Dilepas dari daftar sedang baca." : "Masuk daftar sedang baca (buku tetap di rak) 📖",
    });
    router.refresh();
  }

  return (
    <div>
      <button
        type="button"
        className={`btn sm ${active ? "ghost" : "soft"}`}
        disabled={disabled || busy}
        onClick={go}
        data-testid={active ? "stop-reading" : "start-reading"}
      >
        {busy ? "…" : active ? activeLabel : label}
      </button>
      {msg && <div className={msg.ok ? "ok" : "err"} role="status">{msg.text}</div>}
    </div>
  );
}

export function MoveToReadingButton({ loanId, title, admin = false }: { loanId: string; title: string; admin?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function go() {
    const pesan = admin
      ? `Ubah pinjaman "${title}" menjadi Sedang baca di kantor?\n\nBuku dianggap kembali di rak (stok tersedia lagi, tanpa batas waktu) dan tetap tampil di daftar sedang baca peminjam.`
      : `Ubah "${title}" dari Pinjam menjadi Sedang baca di kantor?\n\nPastikan bukunya ditaruh kembali di rak. Stok rak tersedia lagi, slot pinjam berkurang, dan progres halamanmu tetap aman tanpa batas waktu.`;
    if (!confirm(pesan)) return;
    setBusy(true);
    setErr("");
    const r = await api(`/api/loans/${loanId}/to-reading`, "POST", {});
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "Gagal mengubah status");
    router.refresh();
  }

  return (
    <div>
      <button type="button" className="btn sm ghost" disabled={busy} onClick={go} data-testid="move-to-reading">
        {busy ? "…" : "Pindah ke sedang baca"}
      </button>
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  );
}

export function ReturnLoanButton({ loanId, title, admin = false }: { loanId: string; title: string; admin?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [condition, setCondition] = useState<Condition>("BAIK");
  const [note, setNote] = useState("");

  async function go(cond: Condition = "BAIK", catatan = "") {
    const pesan =
      cond === "HILANG"
        ? `Tandai "${title}" HILANG? Stok buku ini akan berkurang 1.`
        : cond === "BAIK"
          ? admin ? `Tandai "${title}" sudah dikembalikan?` : `Balikin "${title}" sekarang?`
          : `Tandai "${title}" kembali dengan kondisi ${CONDITION_LABEL[cond]}?`;
    if (!confirm(pesan)) return;
    setBusy(true);
    setErr("");
    const r = await api(`/api/loans/${loanId}/return`, "POST", { condition: cond, note: catatan });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "Gagal");
    setOpen(false);
    router.refresh();
  }

  // Peminjam: satu tombol saja, selalu dianggap kondisi baik.
  if (!admin) {
    return (
      <div>
        <button className="btn sm soft" disabled={busy} onClick={() => go("BAIK")} data-testid="return">
          {busy ? "…" : "Balikin"}
        </button>
        {err && <div className="err">{err}</div>}
      </div>
    );
  }

  return (
    <div>
      {!open ? (
        <button className="btn sm soft" disabled={busy} onClick={() => setOpen(true)} data-testid="return">
          Tandai dikembalikan
        </button>
      ) : (
        <div data-testid="return-condition">
          <div className="field" style={{ marginBottom: 6 }}>
            <label htmlFor={`cond-${loanId}`}>Kondisi buku</label>
            <select id={`cond-${loanId}`} value={condition} onChange={(e) => setCondition(e.target.value as Condition)} data-testid="condition-select">
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>{CONDITION_LABEL[c]} — {CONDITION_HINT[c]}</option>
              ))}
            </select>
          </div>
          {condition !== "BAIK" && (
            <div className="field" style={{ marginBottom: 6 }}>
              <label htmlFor={`note-${loanId}`}>Catatan (opsional)</label>
              <input id={`note-${loanId}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. halaman 12 sobek" maxLength={300} />
            </div>
          )}
          <div className="row">
            <button className="btn sm soft" disabled={busy} onClick={() => go(condition, note)} data-testid="confirm-return">
              {busy ? "…" : "Konfirmasi"}
            </button>
            <button className="btn sm ghost" disabled={busy} onClick={() => { setOpen(false); setNote(""); setCondition("BAIK"); }}>Batal</button>
          </div>
        </div>
      )}
      {err && <div className="err">{err}</div>}
    </div>
  );
}
