"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { BookCover } from "./BookCover";

export type BookIssues = { ringan: number; berat: number; hilang: number };
type Owner = { id: string; name: string };
export type AdminBook = {
  ownerId: string | null;
  id: string;
  title: string;
  author: string;
  pages: number | null;
  category: string;
  synopsis: string;
  stock: number;
  active: number;
  coverUrl: string;
  issues?: BookIssues;
  /** Terisi = buku sedang diarsipkan (tidak di rak, tidak bisa dipinjam). */
  archivedAt?: string | null;
};

/** Kategori baku — sengaja daftar tetap supaya rak tidak pecah jadi puluhan label. */
import { CATEGORIES, categoriesInUse } from "@/lib/categories";
import {
  buildExportUrl,
  EMPTY_CATEGORY_FILTER,
  exportMatchesFilter,
  type ExportKind,
  type ExportScope,
} from "@/lib/book-export";
export { CATEGORIES };

const MAX_COVER_MB = 2;

/**
 * Unggah sampul. Dipisah dari POST/PATCH buku supaya:
 *  - buku baru: simpan dulu (dapat id), baru unggah;
 *  - buku lama: unggah langsung, tidak perlu "Simpan perubahan".
 */
function CoverPicker({ bookId, title, author, category, coverUrl, onChanged }: {
  bookId?: string;
  title: string;
  author: string;
  category: string;
  coverUrl: string;
  onChanged: (url: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function upload(file: File) {
    if (!bookId) return;
    setErr("");
    if (file.size > MAX_COVER_MB * 1024 * 1024) return setErr(`Ukuran maksimal ${MAX_COVER_MB} MB`);
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(`/api/books/${bookId}/cover`, { method: "POST", body: fd });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(body.error ?? "Gagal mengunggah sampul");
    onChanged(body.coverUrl ?? "");
  }

  async function remove() {
    if (!bookId) return;
    if (!confirm("Hapus sampul? Buku kembali memakai sampul otomatis.")) return;
    setBusy(true);
    const res = await fetch(`/api/books/${bookId}/cover`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setErr("Gagal menghapus sampul");
    onChanged("");
  }

  return (
    <div className="field">
      <label>Sampul buku</label>
      <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
        <div style={{ width: 76, flex: "none" }}>
          <BookCover book={{ id: bookId ?? "baru", title: title || "Judul buku", author: author || "Penulis", category, coverUrl }} size="sm" />
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          <p className="small muted" style={{ marginTop: 0 }}>
            Kosongkan untuk sampul otomatis (warna kategori). Unggah foto sampul asli supaya rak makin mirip toko buku.
          </p>
          {bookId ? (
            <div className="row">
              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
                {busy ? "Mengunggah…" : coverUrl ? "Ganti gambar" : "Unggah gambar"}
              </button>
              {coverUrl && (
                <button type="button" className="btn sm ghost" disabled={busy} onClick={remove} data-testid="cover-remove">
                  Hapus
                </button>
              )}
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>Simpan buku dulu, lalu unggah sampulnya di daftar.</p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            data-testid="cover-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
              e.target.value = "";
            }}
          />
          {err && <div className="err" role="alert">{err}</div>}
        </div>
      </div>
    </div>
  );
}

function BookForm({ initial, owners, onDone, onCancel }: { owners: Owner[]; initial?: AdminBook; onDone: () => void; onCancel?: () => void }) {
  const [f, setF] = useState({
    title: initial?.title ?? "", author: initial?.author ?? "", pages: initial?.pages?.toString() ?? "",
    category: initial?.category ?? "", synopsis: initial?.synopsis ?? "", stock: String(initial?.stock ?? 1),
  });
  const [ownerId, setOwnerId] = useState(initial?.ownerId ?? "");
  const [coverUrl, setCoverUrl] = useState(initial?.coverUrl ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    const body = { ownerId: ownerId || null, title: f.title, author: f.author, pages: f.pages.trim() ? Number(f.pages) : null, category: f.category, synopsis: f.synopsis, stock: Number(f.stock || 1), coverUrl };
    const r = initial ? await api(`/api/books/${initial.id}`, "PATCH", body) : await api("/api/books", "POST", body);
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "Gagal menyimpan");
    if (!initial) setF({ title: "", author: "", pages: "", category: "", synopsis: "", stock: "1" });
    onDone();
  }
  return (
    <form onSubmit={submit} data-testid={initial ? "edit-book-form" : "add-book-form"}>
      <label className="field">Jenis buku dan pemilik
        <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} name="ownerId">
          <option value="">Perusahaan</option>
          {owners.map((u) => <option key={u.id} value={u.id}>Pribadi · {u.name}</option>)}
        </select>
      </label>
      <div className="field"><label>Judul</label><input value={f.title} onChange={set("title")} name="title" /></div>
      <div className="field"><label>Penulis</label><input value={f.author} onChange={set("author")} name="author" /></div>
      <div className="grid cols2">
        <div className="field"><label>Jumlah halaman</label><input inputMode="numeric" value={f.pages} onChange={set("pages")} name="pages" placeholder="Kosongkan kalau belum tahu" /></div>
        {!ownerId && <div className="field"><label>Stok (eksemplar)</label><input inputMode="numeric" value={f.stock} onChange={set("stock")} name="stock" /></div>}
      </div>
      <div className="field">
        <label>Kategori</label>
        <select value={f.category} onChange={set("category")} name="category">
          <option value="">— pilih kategori —</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="field"><label>Sinopsis / bahasan buku</label><textarea value={f.synopsis} onChange={set("synopsis")} name="synopsis" /></div>
      <CoverPicker
        bookId={initial?.id}
        title={f.title}
        author={f.author}
        category={f.category}
        coverUrl={coverUrl}
        onChanged={setCoverUrl}
      />
      <div className="field">
        <label>Atau tempel URL gambar sampul</label>
        <input value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="https://… (kosongkan untuk sampul otomatis)" name="coverUrl" />
      </div>
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row">
        <button className="btn" disabled={busy} type="submit">{busy ? "Menyimpan…" : initial ? "Simpan perubahan" : "Tambah buku"}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Batal</button>}
      </div>
    </form>
  );
}

function ExportBooksCard({
  allBooks,
  categories,
  hasUncategorized,
  initialKind,
  initialCategory,
  initialScope,
  searchQuery,
  onClose,
}: {
  allBooks: AdminBook[];
  categories: string[];
  hasUncategorized: boolean;
  initialKind: ExportKind;
  initialCategory: string;
  initialScope: ExportScope;
  searchQuery: string;
  onClose: () => void;
}) {
  const [exportKind, setExportKind] = useState<ExportKind>(initialKind);
  const [exportCategory, setExportCategory] = useState(initialCategory);
  const [exportScope, setExportScope] = useState<ExportScope>(initialScope);
  const [includeSearch, setIncludeSearch] = useState(Boolean(searchQuery.trim()));

  const activeQ = includeSearch ? searchQuery.trim() : "";
  const filter = { kind: exportKind, category: exportCategory, scope: exportScope, q: activeQ };
  const matchedCount = allBooks.filter((b) =>
    exportMatchesFilter(
      {
        ownerId: b.ownerId,
        category: b.category,
        title: b.title,
        author: b.author,
        archivedAt: b.archivedAt ?? null,
      },
      filter,
    ),
  ).length;
  const href = buildExportUrl(filter);

  return (
    <div className="card" data-testid="export-books-card">
      <h2>Unduh daftar buku</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        Format CSV — bisa langsung dibuka di Excel atau Google Sheets. Memuat judul, penulis, jenis (Perusahaan / Milik Pribadi), pemilik, kategori, status, stok, dan kondisi.
      </p>
      <div className="grid cols2">
        <label className="field" style={{ minWidth: 0 }}>
          Jenis buku
          <select
            value={exportKind}
            onChange={(e) => setExportKind(e.target.value as ExportKind)}
            data-testid="export-kind"
          >
            <option value="">Semua jenis</option>
            <option value="perusahaan">Perusahaan</option>
            <option value="pribadi">Milik pribadi</option>
          </select>
        </label>
        <label className="field" style={{ minWidth: 0 }}>
          Kategori
          <select
            value={exportCategory}
            onChange={(e) => setExportCategory(e.target.value)}
            data-testid="export-category"
          >
            <option value="">Semua kategori</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            {hasUncategorized && <option value={EMPTY_CATEGORY_FILTER}>Tanpa kategori</option>}
          </select>
        </label>
      </div>
      <label className="field">
        Status buku
        <select
          value={exportScope}
          onChange={(e) => setExportScope(e.target.value as ExportScope)}
          data-testid="export-scope"
        >
          <option value="rak">Di rak saja</option>
          <option value="arsip">Arsip saja</option>
          <option value="semua">Semua (di rak &amp; arsip)</option>
        </select>
      </label>
      {searchQuery.trim() && (
        <label className="row small" style={{ marginBottom: 12, cursor: "pointer", fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={includeSearch}
            onChange={(e) => setIncludeSearch(e.target.checked)}
            style={{ width: 18, minHeight: 18, margin: 0 }}
            data-testid="export-include-search"
          />
          <span>Sertakan kata pencarian &ldquo;{searchQuery.trim()}&rdquo;</span>
        </label>
      )}
      <p className="small muted" data-testid="export-count">
        {matchedCount > 0 ? `${matchedCount} buku siap diunduh.` : "Tidak ada buku yang cocok dengan filter ini."}
      </p>
      <div className="row">
        {matchedCount > 0 ? (
          <a className="btn" href={href} download data-testid="download-books-csv">
            Unduh CSV ({matchedCount} buku)
          </a>
        ) : (
          <button type="button" className="btn" disabled data-testid="download-books-csv">
            Unduh CSV (0 buku)
          </button>
        )}
        <button type="button" className="btn ghost" onClick={onClose}>Tutup</button>
      </div>
    </div>
  );
}

export function AdminBooks({ books, owners, archived = [], totalIssues = 0 }: { owners: Owner[]; books: AdminBook[]; archived?: AdminBook[]; totalIssues?: number }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  // Tab "rak" (default) vs "arsip". Dipisah supaya buku yang disimpan tidak
  // tercampur dengan koleksi aktif — dan supaya jumlah arsip terlihat jelas.
  const [tab, setTab] = useState<"rak" | "arsip">("rak");
  const list = tab === "rak" ? books : archived;
  const allBooks = [...books, ...archived];
  const [kind, setKind] = useState<ExportKind>("");
  const [category, setCategory] = useState("");
  const ownerNames = new Map(owners.map((u) => [u.id, u.name]));
  const usedCategories = categoriesInUse(allBooks.map((b) => b.category));
  const hasUncategorized = allBooks.some((b) => !b.category.trim());
  const filtered = list.filter((b) => {
    if (kind && (b.ownerId ? "pribadi" : "perusahaan") !== kind) return false;
    if (category === EMPTY_CATEGORY_FILTER) return !b.category.trim();
    if (category && b.category !== category) return false;
    return true;
  });
  const shown = filtered.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q.toLowerCase()));
  const bermasalah = books.filter((b) => b.issues && (b.issues.ringan + b.issues.berat + b.issues.hilang) > 0);
  const tanpaSampul = filtered.filter((b) => !b.coverUrl).length;

  async function del(b: AdminBook) {
    if (!confirm(`Hapus "${b.title}" PERMANEN?\n\nSampul, riwayat pinjam, dan progres baca buku ini ikut terhapus dan tidak bisa dibatalkan.\n\nKalau hanya ingin menyimpan bukunya, pakai "Arsipkan" — datanya tetap utuh.`)) return;
    setErr("");
    const r = await api(`/api/books/${b.id}`, "DELETE");
    if (!r.ok) return setErr(r.error ?? "Gagal menghapus");
    router.refresh();
  }

  /** Arsipkan (simpan) atau kembalikan ke rak. Tidak menghapus apa pun. */
  async function arsip(b: AdminBook, archived: boolean) {
    const pesan = archived
      ? `Arsipkan "${b.title}"?\n\nBuku hilang dari rak dan tidak bisa dipinjam lagi. Sampul, riwayat pinjam, dan progres baca tetap tersimpan, dan bisa dikembalikan ke rak kapan saja.` +
        (b.active > 0
          ? `\n\nPerhatian: ${b.active} pinjaman masih berjalan dan akan OTOMATIS ditandai dikembalikan — buku hilang dari status pinjam peminjamnya. Pastikan bukunya memang sudah di tangan admin.`
          : "")
      : `Kembalikan "${b.title}" ke rak?\n\nBuku muncul lagi di rak dan bisa dipinjam anggota.`;
    if (!confirm(pesan)) return;
    setErr("");
    setNote("");
    setBusy(b.id);
    const r = await api<{ pesan?: string }>(`/api/books/${b.id}/archive`, "POST", { archived });
    setBusy(null);
    if (!r.ok) return setErr(r.error ?? "Gagal mengarsipkan");
    setNote(r.pesan ?? (archived ? "Buku diarsipkan." : "Buku kembali ke rak."));
    router.refresh();
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <input style={{ flex: 1, minWidth: 160 }} type="search" placeholder="Cari buku…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            setExporting((v) => !v);
            setAdding(false);
          }}
          data-testid="toggle-export-books"
        >
          {exporting ? "Tutup unduh" : "Unduh daftar"}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setAdding((v) => !v);
            setExporting(false);
          }}
          data-testid="toggle-add-book"
        >
          {adding ? "Tutup" : "+ Tambah buku"}
        </button>
      </div>
      <div className="grid cols2">
        <label className="field" style={{ minWidth: 0 }}>
          Jenis buku
          <select value={kind} onChange={(e) => setKind(e.target.value as ExportKind)} data-testid="filter-kind">
            <option value="">Semua jenis</option>
            <option value="perusahaan">Perusahaan</option>
            <option value="pribadi">Milik pribadi</option>
          </select>
        </label>
        <label className="field" style={{ minWidth: 0 }}>
          Kategori
          <select value={category} onChange={(e) => setCategory(e.target.value)} data-testid="filter-category">
            <option value="">Semua kategori</option>
            {usedCategories.map((c) => <option key={c} value={c}>{c}</option>)}
            {hasUncategorized && <option value={EMPTY_CATEGORY_FILTER}>Tanpa kategori</option>}
          </select>
        </label>
      </div>
      {exporting && (
        <ExportBooksCard
          allBooks={allBooks}
          categories={usedCategories}
          hasUncategorized={hasUncategorized}
          initialKind={kind}
          initialCategory={category}
          initialScope={tab}
          searchQuery={q}
          onClose={() => setExporting(false)}
        />
      )}
      {adding && <div className="card"><h2>Buku baru</h2><BookForm owners={owners} onDone={() => { setAdding(false); router.refresh(); }} onCancel={() => setAdding(false)} /></div>}
      {err && <div className="err" role="alert">{err}</div>}
      {note && <div className="ok" role="status" data-testid="arsip-note">{note}</div>}
      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rak"}
          className={tab === "rak" ? "on" : ""}
          onClick={() => { setTab("rak"); setEditing(null); }}
          data-testid="tab-rak"
        >
          📚 Di rak ({books.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "arsip"}
          className={tab === "arsip" ? "on" : ""}
          onClick={() => { setTab("arsip"); setEditing(null); }}
          data-testid="tab-arsip"
        >
          🗄️ Arsip ({archived.length})
        </button>
      </div>
      {tab === "arsip" && (
        <div className="card" style={{ borderLeft: "4px solid #64748b" }}>
          <h2 style={{ marginTop: 0 }}>Buku yang disimpan</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Buku di sini <b>tidak</b> muncul di rak dan tidak bisa dipinjam, tapi sampul, riwayat pinjam, dan progres baca tetap utuh.
            Tekan <b>Kembalikan ke rak</b> kalau mau dipinjamkan lagi.
          </p>
        </div>
      )}
      {totalIssues > 0 && tab === "rak" && (
        <div className="card" data-testid="damage-summary" style={{ borderLeft: "4px solid #d97706" }}>
          <h2 style={{ marginTop: 0 }}>Buku bermasalah ({bermasalah.length} judul)</h2>
          <p className="muted small" style={{ marginTop: 0 }}>
            Tercatat dari pengembalian: {totalIssues} kejadian. Buku hilang sudah otomatis mengurangi stok.
          </p>
          <ul className="list">
            {bermasalah.map((b) => (
              <li key={b.id} data-testid="damaged-book">
                <span style={{ flex: 1 }}>{b.title}</span>
                {!!b.issues!.ringan && <span className="chip amber">{b.issues!.ringan} ringan</span>}
                {!!b.issues!.berat && <span className="chip red">{b.issues!.berat} berat</span>}
                {!!b.issues!.hilang && <span className="chip red">{b.issues!.hilang} hilang</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted small">
        {shown.length} dari {filtered.length} judul · {tab === "rak"
          ? tanpaSampul > 0 ? `${tanpaSampul} masih pakai sampul otomatis` : "semua judul sudah punya gambar sampul"
          : `${archived.length} buku disimpan, datanya utuh`}
      </p>
      {shown.length === 0 && (
        <p className="muted">
          {tab === "arsip" ? "Belum ada buku yang diarsipkan." : "Tidak ada buku yang cocok."}
        </p>
      )}
      {shown.map((b) => (
        <div className="card" key={b.id} data-testid={tab === "arsip" ? "archived-book" : "admin-book"}>
          {editing === b.id ? (
            <BookForm owners={owners} initial={b} onDone={() => { setEditing(null); router.refresh(); }} onCancel={() => setEditing(null)} />
          ) : (
            <>
              <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 12 }}>
                <div style={{ width: 56, flex: "none" }}>
                  <BookCover book={b} size="xs" />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {b.ownerId && <span className="chip">Pribadi · {ownerNames.get(b.ownerId)}</span>}
                  <h3 style={{ margin: 0 }}>{b.title}</h3>
                  <div className="small muted">
                    {b.author} · {b.pages ? `${b.pages} hlm` : "halaman belum diisi"}{!b.ownerId && ` · stok ${b.stock}`}{b.active ? ` (${b.active} dipinjam)` : ""}
                  </div>
                  {b.archivedAt && (
                    <div className="meta" style={{ marginTop: 4 }}>
                      <span className="chip" data-testid="chip-arsip">🗄️ diarsipkan</span>
                      {b.active > 0 && <span className="chip amber">{b.active} pinjaman masih berjalan</span>}
                    </div>
                  )}
                  {b.issues && (b.issues.ringan + b.issues.berat + b.issues.hilang) > 0 && (
                    <div className="meta" style={{ marginTop: 4 }}>
                      {!!b.issues.ringan && <span className="chip amber">{b.issues.ringan}× rusak ringan</span>}
                      {!!b.issues.berat && <span className="chip red">{b.issues.berat}× rusak berat</span>}
                      {!!b.issues.hilang && <span className="chip red">{b.issues.hilang}× hilang</span>}
                    </div>
                  )}
                </div>
                {b.category && <span className="chip">{b.category}</span>}
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                {b.archivedAt ? (
                  <button
                    className="btn sm"
                    disabled={busy === b.id}
                    onClick={() => arsip(b, false)}
                    data-testid="unarchive-book"
                  >
                    {busy === b.id ? "Memproses…" : "Kembalikan ke rak"}
                  </button>
                ) : (
                  <>
                    <button className="btn sm ghost" onClick={() => setEditing(b.id)}>Edit</button>
                    <button
                      className="btn sm ghost"
                      disabled={busy === b.id}
                      onClick={() => arsip(b, true)}
                      data-testid="archive-book"
                    >
                      {busy === b.id ? "Memproses…" : "Arsipkan"}
                    </button>
                    <button className="btn sm danger" onClick={() => del(b)} data-testid="delete-book">Hapus</button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      ))}
    </>
  );
}
