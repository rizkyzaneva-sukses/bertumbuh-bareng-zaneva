"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

type Book = { id: string; title: string; author: string; pages: number | null };

export function PersonalBookForm({ ownerId, book }: { ownerId: string; book?: Book }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const data = { ownerId, title: values.get("title"), author: values.get("author"),
      pages: values.get("pages") ? Number(values.get("pages")) : null };
    const r = await api(book ? `/api/books/${book.id}` : "/api/books", book ? "PATCH" : "POST", data);
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Gagal menyimpan buku.");
    setOpen(false);
    router.refresh();
  }

  async function remove() {
    if (!book || !confirm(`Hapus "${book.title}" beserta riwayat bacanya?`)) return;
    setBusy(true);
    const r = await api(`/api/books/${book.id}`, "DELETE");
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Gagal menghapus buku.");
    router.replace("/buku?jenis=pribadi");
    router.refresh();
  }

  return (
    <div style={{ marginBlock: 12 }}>
      <div className="row">
        <button className="btn sm" disabled={busy} onClick={() => { setOpen(!open); setError(""); }}>
          {open ? "Batal" : book ? "Edit buku pribadi" : "Tambah buku pribadi"}
        </button>
        {book && <button className="btn sm danger" disabled={busy} onClick={remove}>Hapus</button>}
      </div>
      {open && <form className="card" onSubmit={submit}>
        <label className="field">Judul<input name="title" required maxLength={200} defaultValue={book?.title} /></label>
        <label className="field">Penulis<input name="author" required maxLength={200} defaultValue={book?.author} /></label>
        <label className="field">Jumlah halaman (opsional)<input type="number" name="pages" min={1} max={10000} defaultValue={book?.pages ?? ""} /></label>
        <button className="btn" disabled={busy}>{busy ? "Menyimpan…" : "Simpan"}</button>
      </form>}
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}
