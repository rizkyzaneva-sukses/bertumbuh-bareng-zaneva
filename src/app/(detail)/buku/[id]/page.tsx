import { PersonalBookForm } from "@/components/PersonalBookForm";
import { visibleBooks } from "@/lib/book-access";
import { ReadingControls } from "@/components/ReadingControls";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { MAX_ACTIVE_LOANS } from "@/lib/loans";
import { displayPhone } from "@/lib/phone";
import { BookCover } from "@/components/BookCover";
import { BorrowButton, MoveToReadingButton, ShelfReadingButton } from "@/components/LoanActions";
import { ProgressBar } from "@/components/ReadingControls";
import { formatDateTimeWib, formatTanggal, formatTanggalPendek, jakartaKey, keyFromDbDate } from "@/lib/dates";
import { effectiveStatus } from "@/lib/loan-status";
import { CONDITION_LABEL, isCondition } from "@/lib/conditions";
import { StatusChip, ConditionChip } from "@/components/ui";
import { getLoanWorkingDays } from "@/lib/settings";

export const dynamic = "force-dynamic";

/**
 * Detail buku.
 *
 * Sebelumnya kartu di rak cuma <article> tanpa tautan — Bos mengeluh
 * *"app ini saya ga bisa klik untuk lihat detail bukunya ya?"*. Halaman ini
 * menjawab itu: sinopsis lengkap, siapa yang sedang memegang, siapa yang sedang
 * membaca di kantor, progres baca sendiri, dan tombol pinjam / sedang baca.
 */
export default async function DetailBukuPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();

  const book = await prisma.book.findUnique({ where: { ...visibleBooks(user), id }, include: { owner: { select: { name: true, phone: true } } } });
  if (!book) notFound();
  // Buku arsip tidak ada di rak, jadi anggota yang menyimpan URL lamanya tidak
  // boleh tetap membuka halaman detail + tombol pinjamnya. Admin tetap bisa
  // (dari Panel Admin) supaya bisa mengembalikannya ke rak.
  if (book.archivedAt && user.role !== "ADMIN") notFound();

  const [active, myLoans, myProgress, officeReadingRows, lamaPinjam] = await Promise.all([
    prisma.loan.findMany({
      where: { bookId: id, returnedAt: null },
      select: { userId: true, dueDate: true, user: { select: { name: true, phone: true } } },
      orderBy: { borrowedAt: "asc" },
    }),
    prisma.loan.findMany({
      where: { userId: user.id, returnedAt: null },
      select: { id: true, bookId: true },
    }),
    prisma.readingProgress.findUnique({
      where: { userId_bookId: { userId: user.id, bookId: id } },
      select: { lastPage: true, totalPages: true, status: true, finishedAt: true, readingSince: true },
    }),
    book.ownerId
      ? Promise.resolve([])
      : prisma.readingProgress.findMany({
          where: { bookId: id, readingSince: { not: null } },
          select: { userId: true, readingSince: true, user: { select: { name: true, phone: true } } },
          orderBy: { readingSince: "asc" },
        }),
    getLoanWorkingDays(),
  ]);

  // Riwayat pinjam lengkap buku ini — hanya admin (anggota tidak perlu tahu
  // siapa saja yang pernah meminjam). Buku pribadi tidak bisa dipinjam.
  const isAdmin = user.role === "ADMIN";
  const loanHistory =
    isAdmin && !book.ownerId
      ? await prisma.loan.findMany({
          where: { bookId: id },
          select: {
            id: true,
            userId: true,
            borrowedAt: true,
            dueDate: true,
            returnedAt: true,
            returnedVia: true,
            status: true,
            condition: true,
            conditionNote: true,
            renewCount: true,
            user: { select: { name: true, phone: true } },
          },
          orderBy: { borrowedAt: "desc" },
        })
      : [];
  const via = { LINK: "lewat link WA", USER: "oleh peminjam", ADMIN: "oleh admin" } as const;

  const taken = active.length;
  const available = Math.max(0, book.stock - taken);
  const myLoan = myLoans.find((l) => l.bookId === id) ?? null;
  const mine = Boolean(myLoan);
  const slotsFull = myLoans.length >= MAX_ACTIVE_LOANS;
  const borrowerIds = new Set(active.map((l) => l.userId));
  const holders = [...new Set(active.map((l) => l.user.name.trim() || displayPhone(l.user.phone)))];
  // Jatuh tempo terdekat — informasi paling berguna kalau bukunya sedang dipinjam.
  const dueTerdekat = active.length ? keyFromDbDate(active[0].dueDate) : null;
  const myReadingSince = !book.ownerId && !mine && myProgress?.readingSince ? jakartaKey(myProgress.readingSince) : null;
  const officeReaders = officeReadingRows
    .filter((r) => !borrowerIds.has(r.userId) && r.readingSince)
    .map((r) => ({
      userId: r.userId,
      name: r.user.name.trim() || displayPhone(r.user.phone),
      sinceKey: jakartaKey(r.readingSince!),
    }));

  const totalPages = myProgress?.totalPages ?? book.pages ?? null;
  const finished = myProgress?.status === "SELESAI";
  const percent = totalPages && myProgress ? Math.round((Math.min(myProgress.lastPage, totalPages) / totalPages) * 100) : null;

  return (
    <>
      <p style={{ marginTop: 0 }}>
        <Link href="/buku" className="muted" style={{ textDecoration: "none" }}>
          ← Rak Buku
        </Link>
      </p>

      <div className="detail-head">
        <div className="detail-cover">
          <BookCover book={book} size="lg" />
        </div>
        <div className="detail-meta">
          <h1 style={{ marginBottom: 4 }}>{book.title}</h1>
          <p className="muted" style={{ margin: "0 0 8px" }}>
            {book.author}
            {book.pages ? ` · ${book.pages} hlm` : ""}
          </p>
          <div className="row" style={{ marginBottom: 10 }}>
            {book.category ? <span className="chip accent">{book.category}</span> : null}
            {book.owner ? <span className="chip">Pribadi{user.role === "ADMIN" && ` · ${book.owner.name || displayPhone(book.owner.phone)}`}</span> : mine ? (
              <span className="chip amber">Kamu pinjam</span>
            ) : available > 0 ? (
              <span className="chip green">Tersedia {available}/{book.stock}</span>
            ) : (
              <span className="chip red">Semua dipinjam</span>
            )}
            {myReadingSince && <span className="chip green">Sedang kamu baca · sejak {formatTanggalPendek(myReadingSince)}</span>}
          </div>

          {book.ownerId === user.id && <PersonalBookForm ownerId={user.id} book={{ id, title: book.title, author: book.author, pages: book.pages }} />}
          {!book.ownerId && (
            <div className="row">
              <BorrowButton
                bookId={book.id}
                title={book.title}
                lamaHari={lamaPinjam}
                disabled={mine || available < 1 || slotsFull}
                label={mine ? "Sedang dipinjam" : available < 1 ? "Habis" : "Pinjam bawa pulang"}
              />
              {!mine && (
                <ShelfReadingButton
                  bookId={book.id}
                  title={book.title}
                  active={Boolean(myReadingSince)}
                  disabled={!myReadingSince && available < 1}
                  label="Sedang baca (di kantor)"
                  activeLabel="Berhenti baca"
                />
              )}
            </div>
          )}
          {!book.ownerId && slotsFull && !mine ? (
            <p className="muted" style={{ fontSize: ".82rem", margin: "6px 0 0" }}>
              Slot pinjam bawa pulang penuh (maks {MAX_ACTIVE_LOANS}). Tetap bisa klik <b>Sedang baca</b> kalau dibaca di kantor.
            </p>
          ) : null}
        </div>
      </div>

      {myLoan && dueTerdekat ? (
        <div className="card" style={{ marginTop: 14 }}>
          <b>Sedang kamu pinjam (dibawa pulang)</b>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Jatuh tempo {formatTanggal(dueTerdekat)}. Bisa diperpanjang dari menu Riwayat, atau pindahkan ke Sedang baca kalau bukunya ditaruh kembali di rak.
          </p>
          <div className="row" style={{ marginTop: 10 }}>
            <MoveToReadingButton loanId={myLoan.id} title={book.title} />
          </div>
        </div>
      ) : null}

      {myReadingSince ? (
        <div className="card" style={{ marginTop: 14 }} data-testid="my-shelf-reading">
          <b>Sedang kamu baca di kantor</b>
          <p className="muted small" style={{ margin: "4px 0 0" }}>
            Mulai baca {formatTanggal(myReadingSince)} · tanpa batas waktu · buku tetap di rak.
          </p>
          {myProgress && totalPages ? (
            <>
              <div className="small" style={{ marginTop: 8 }}>
                Halaman <b>{myProgress.lastPage}</b> dari {totalPages} ({percent}%)
              </div>
              <ProgressBar percent={percent ?? 0} />
            </>
          ) : null}
          <ReadingControls
            bookId={id}
            title={book.title}
            totalPages={book.pages}
            lastPage={myProgress?.lastPage ?? 0}
            finished={finished}
          />
        </div>
      ) : null}

      {!mine && holders.length > 0 ? (
        <div className="card" style={{ marginTop: 14 }}>
          <b>Sedang dipinjam (dibawa pulang)</b>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            {holders.join(", ")}
            {dueTerdekat ? ` · kembali ${formatTanggal(dueTerdekat)}` : ""}
          </p>
        </div>
      ) : null}

      {officeReaders.length > 0 ? (
        <div className="card" style={{ marginTop: 14 }} data-testid="detail-office-readers">
          <b>Sedang dibaca di kantor ({officeReaders.length})</b>
          <ul className="list" style={{ marginTop: 4 }}>
            {officeReaders.map((r) => (
              <li key={r.userId}>
                <b>{r.name}</b>{r.userId === user.id ? " (kamu)" : ""}
                <span className="small muted"> · mulai {formatTanggalPendek(r.sinceKey)}</span>
              </li>
            ))}
          </ul>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            Buku tetap berada di rak (tidak dibawa pulang), jadi tetap bisa dibaca atau dipinjam.
          </p>
        </div>
      ) : null}

      {book.ownerId === user.id && <div className="card"><ReadingControls bookId={id} title={book.title} totalPages={book.pages} lastPage={myProgress?.lastPage ?? 0} finished={finished} /></div>}
      {!book.ownerId && !myReadingSince && myProgress && totalPages ? (
        <div className="card" style={{ marginTop: 14 }}>
          <b>{finished ? "Sudah selesai dibaca" : "Progres bacamu"}</b>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Halaman {myProgress.lastPage} dari {totalPages} ({percent}%)
          </p>
          <ProgressBar percent={percent ?? 0} />
        </div>
      ) : null}

      <div className="card" style={{ marginTop: 14 }}>
        <b>Sinopsis</b>
        <p style={{ margin: "6px 0 0", lineHeight: 1.65 }}>
          {book.synopsis?.trim() || <span className="muted">Belum ada sinopsis untuk buku ini.</span>}
        </p>
      </div>

      {isAdmin && !book.ownerId ? (
        <div className="card" style={{ marginTop: 14 }} data-testid="admin-loan-history">
          <b>Riwayat peminjaman ({loanHistory.length})</b>
          <span className="small muted"> · hanya terlihat oleh admin</span>
          {loanHistory.length === 0 ? (
            <p className="muted" style={{ margin: "6px 0 0" }}>Buku ini belum pernah dipinjam.</p>
          ) : (
            <ul className="list" style={{ marginTop: 4 }}>
              {loanHistory.map((l) => (
                <li key={l.id}>
                  <div className="row between">
                    <div style={{ minWidth: 0 }}>
                      <b>{l.user.name.trim() || displayPhone(l.user.phone)}</b>
                      <span className="small muted"> · {displayPhone(l.user.phone)}</span>
                    </div>
                    <span className="row" style={{ gap: 4 }}>
                      {isCondition(l.condition) && l.condition !== "BAIK" && <ConditionChip condition={l.condition} />}
                      <StatusChip status={effectiveStatus(l)} />
                    </span>
                  </div>
                  <div className="small muted">
                    Dipinjam {formatDateTimeWib(l.borrowedAt)}
                    {l.returnedAt
                      ? ` · kembali ${formatDateTimeWib(l.returnedAt)}${l.returnedVia ? ` ${via[l.returnedVia]}` : ""}`
                      : ` · tempo ${formatTanggalPendek(keyFromDbDate(l.dueDate))}`}
                    {l.renewCount > 0 ? ` · diperpanjang ${l.renewCount}×` : ""}
                    {l.returnedAt && isCondition(l.condition) ? ` · kondisi ${CONDITION_LABEL[l.condition]}` : ""}
                  </div>
                  {l.conditionNote && <div className="small" style={{ fontStyle: "italic" }}>“{l.conditionNote}”</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {!book.ownerId && <p className="muted" style={{ fontSize: ".78rem", marginTop: 14 }}>
        Sedang baca di kantor: tanpa batas waktu (buku tetap di rak) · Pinjam bawa pulang: {lamaPinjam} hari kerja (Ahad tidak dihitung) · stok {book.stock} eksemplar
      </p>}
    </>
  );
}
