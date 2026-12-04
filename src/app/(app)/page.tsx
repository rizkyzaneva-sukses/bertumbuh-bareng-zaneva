import { PersonalReading } from "@/components/PersonalReading";
import { COMPANY_BOOKS, visibleBooks } from "@/lib/book-access";
import { displayPhone } from "@/lib/phone";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { MAX_ACTIVE_LOANS, effectiveStatus } from "@/lib/loan-status";
import { diffDays, formatTanggalPendek, keyFromDbDate } from "@/lib/dates";
import { getRingkasanBeranda, unfinishedFor } from "@/lib/stats";
import { progressMap, toProgressView } from "@/lib/reading";
import { DueText, StatusChip } from "@/components/ui";
import { BorrowButton, MoveToReadingButton, ReturnLoanButton, ShelfReadingButton } from "@/components/LoanActions";
import { ReadingControls, RenewButton, ProgressBar } from "@/components/ReadingControls";
import { BookCover } from "@/components/BookCover";
import { addDays, jakartaKey } from "@/lib/dates";
import { getLoanWorkingDays } from "@/lib/settings";
import { RAK_FILTER } from "@/lib/archive";
import { myTeamStatus } from "@/lib/kelompok";

/** Buku dianggap "baru" selama 7 hari sejak masuk rak. */
const BARU_HARI = 7;

export default async function Beranda() {
  const user = await requireUser();
  const todayKey = jakartaKey(new Date());
  const baruSejak = new Date(addDays(todayKey, -(BARU_HARI - 1)) + "T00:00:00Z");
  const [loans, ringkas, prog, lanjutAll, baru, officeReadingRows, lamaPinjam, tim] = await Promise.all([
    prisma.loan.findMany({ where: { userId: user.id, book: COMPANY_BOOKS }, include: { book: true }, orderBy: { borrowedAt: "desc" } }),
    getRingkasanBeranda(user.id),
    progressMap(user.id),
    unfinishedFor(user.id),
    prisma.book.findMany({ where: { ...visibleBooks(user), createdAt: { gte: baruSejak }, archivedAt: null }, include: { owner: { select: { name: true, phone: true } } }, orderBy: { createdAt: "desc" }, take: 12 }),
    prisma.readingProgress.findMany({
      where: { userId: user.id, readingSince: { not: null }, book: { ...RAK_FILTER, ...COMPANY_BOOKS } },
      include: { book: true },
      orderBy: { readingSince: "desc" },
    }),
    getLoanWorkingDays(),
    // Status tim untuk kartu lomba di Beranda. Gagal baca kelompok TIDAK boleh
    // menggagalkan Beranda — kalau tabel belum ada / lomba belum diatur,
    // anggaplah tidak punya tim.
    myTeamStatus(user.id).catch(() => null),
  ]);
  const active = loans.filter((l) => !l.returnedAt);
  const done = loans.filter((l) => l.returnedAt);
  const activeBookIds = new Set(active.map((l) => l.bookId));
  const officeReading = officeReadingRows.filter((r) => !activeBookIds.has(r.bookId));
  const officeReadingIds = new Set(officeReading.map((r) => r.bookId));
  const officeLoanCounts = officeReading.length
    ? new Map(
        (
          await prisma.loan.groupBy({
            by: ["bookId"],
            where: { bookId: { in: [...officeReadingIds] }, returnedAt: null },
            _count: true,
          })
        ).map((x) => [x.bookId, x._count]),
      )
    : new Map<string, number>();
  const lanjut = lanjutAll.filter((x) => !officeReadingIds.has(x.bookId) && !activeBookIds.has(x.bookId));
  const finishedBooks = ringkas.finishedBooks;
  const me = ringkas.myRank !== null ? { rank: ringkas.myRank } : undefined;
  return (
    <>
      <h1>Halo, {user.name.trim().split(" ")[0] || "Sahabat"} 👋</h1>
      <p className="muted">Yuk bertumbuh bareng. Satu halaman sehari juga jalan.</p>

      <div className="grid cols2" style={{ marginBottom: 14 }}>
        <div className="stat"><b data-testid="slot-used">{active.length}/{MAX_ACTIVE_LOANS}</b><span>Slot pinjam</span></div>
        <div className="stat"><b data-testid="my-finished">{finishedBooks}</b><span>{me ? `Selesai · peringkat #${me.rank}` : "Selesai dibaca"}</span></div>
      </div>

      {lanjut.length > 0 && (
        <div className="hero" data-testid="continue-banner">
          <BookCover
            book={{ id: lanjut[0].book.id, title: lanjut[0].book.title, author: lanjut[0].book.author, category: lanjut[0].book.category, coverUrl: lanjut[0].book.coverUrl }}
            size="sm"
          />
          <div className="hero-body">
            <b>Lanjutkan bacaanmu</b>
            <div className="small muted">
              {lanjut[0].book.title} — halaman {lanjut[0].lastPage}
              {lanjut[0].totalPages ? `/${lanjut[0].totalPages}` : ""} ({lanjut[0].percent}%)
              {lanjut.length > 1 ? ` · +${lanjut.length - 1} lainnya` : ""}
            </div>
            <ProgressBar percent={lanjut[0].percent} />
            <Link className="btn sm soft" href="/riwayat">Lanjut</Link>
          </div>
        </div>
      )}

      {baru.length > 0 && (
        <>
          <div className="row between" style={{ marginTop: 4 }}>
            <h2 style={{ margin: 0 }}>Baru masuk rak</h2>
            <Link href="/buku" className="small">Semua buku</Link>
          </div>
          <p className="shelf-hint">Masuk dalam 7 hari terakhir. Setelah itu pindah ke rak biasa.</p>
          <div className="mini-list" data-testid="buku-baru">
            {baru.map((b) => (
              <Link key={b.id} href={`/buku/${b.id}`} className="mini" style={{ color: "inherit", textDecoration: "none" }}>
                <BookCover book={b} size="sm" />
                <div className="tile-title">{b.title}</div>
                {b.owner && <span className="chip">Pribadi{user.role === "ADMIN" && ` · ${b.owner.name || displayPhone(b.owner.phone)}`}</span>}
              </Link>
            ))}
          </div>
        </>
      )}

      <PersonalReading userId={user.id} />
      {/* Kartu tim — hanya muncul kalau orangnya sudah masuk kelompok dan
          papannya dibuka. Ditaruh di atas "Pinjaman saya" karena ini yang
          ditagih tiap hari (target harian), bukan pinjaman. */}
      {tim && (
        <Link
          href="/kelompok"
          className="card"
          style={{ display: "block", color: "inherit", textDecoration: "none" }}
          data-testid="kartu-tim"
        >
          <div className="row between">
            <div style={{ minWidth: 0 }}>
              <b style={{ fontSize: "1rem" }}>
                {tim.team.emoji ? `${tim.team.emoji} ` : ""}
                {tim.team.name}
              </b>
              <div className="small muted">
                Peringkat {tim.rank} dari {tim.totalTeams} · {tim.team.points >= 0 ? "+" : ""}
                {tim.team.points} poin
              </div>
            </div>
            {tim.today && (
              <span
                className={`chip ${
                  tim.today.status === "LOLOS" ? "green" : tim.today.status === "LIBUR" ? "" : "red"
                }`}
                style={{ flex: "none" }}
              >
                {tim.today.status === "LOLOS"
                  ? `✓ ${tim.today.pages}/${tim.today.target}`
                  : tim.today.status === "LIBUR"
                    ? "libur"
                    : `bolong ${tim.today.pages}/${tim.today.target}`}
              </span>
            )}
          </div>
          {tim.today && tim.today.status === "BOLONG" && (
            <div className="small" style={{ marginTop: 6, color: "var(--red)" }}>
              Kurang {Math.abs(tim.today.gap)} halaman lagi untuk lolos hari ini — tim kamu bergantung pada ini.
            </div>
          )}
        </Link>
      )}

      {officeReading.length > 0 && (
        <section data-testid="office-reading-section">
          <h2>Sedang kubaca di kantor ({officeReading.length})</h2>
          <p className="muted small" style={{ marginTop: -6 }}>
            Buku tetap ada di rak (tidak dibawa pulang) dan tanpa batas waktu.
          </p>
          {officeReading.map((r) => {
            const p = toProgressView(r);
            const sinceKey = jakartaKey(r.readingSince!);
            const days = Math.max(0, diffDays(sinceKey, todayKey));
            const avail = Math.max(0, r.book.stock - (officeLoanCounts.get(r.bookId) ?? 0));
            return (
              <div className="card" key={r.id} data-testid="office-reading-card">
                <div className="row between" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 12 }}>
                  <div style={{ width: 52, flex: "none" }}>
                    <BookCover book={r.book} size="xs" />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 style={{ margin: 0 }}>
                      <Link href={`/buku/${r.bookId}`} style={{ color: "inherit" }}>{r.book.title}</Link>
                    </h3>
                    <div className="small muted">{r.book.author}</div>
                    <div className="small muted">
                      Mulai baca {formatTanggalPendek(sinceKey)} · {days === 0 ? "hari ini" : `${days} hari`} · tanpa batas waktu
                    </div>
                  </div>
                  <span className="chip green">Di kantor</span>
                </div>

                {p.lastPage > 0 && (
                  <>
                    <div className="small" style={{ marginTop: 8 }}>
                      Halaman <b>{p.lastPage}</b>{r.book.pages ? <> dari {r.book.pages}</> : null} · {p.percent}%
                    </div>
                    <ProgressBar percent={p.percent} />
                  </>
                )}

                <ReadingControls
                  bookId={r.bookId}
                  title={r.book.title}
                  totalPages={r.book.pages}
                  lastPage={p.lastPage}
                  finished={p.status === "SELESAI"}
                />

                <div className="row" style={{ marginTop: 10, gap: 8 }}>
                  <BorrowButton
                    bookId={r.bookId}
                    title={r.book.title}
                    lamaHari={lamaPinjam}
                    disabled={avail < 1 || active.length >= MAX_ACTIVE_LOANS}
                    label={avail < 1 ? "Sedang dipinjam orang" : "Pinjam bawa pulang"}
                  />
                  <ShelfReadingButton bookId={r.bookId} title={r.book.title} active activeLabel="Berhenti baca" />
                </div>
              </div>
            );
          })}
        </section>
      )}
      <h2>Pinjaman saya</h2>
      {active.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>Belum ada buku yang dipinjam. <Link href="/buku">Cari buku di rak →</Link></p>
        </div>
      ) : (
        active.map((l) => {
          const st = effectiveStatus(l);
          const p = prog.get(l.bookId) ?? null;
          return (
            <div className="card" key={l.id} data-testid="my-loan">
              <div className="row between" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 12 }}>
                <div style={{ width: 52, flex: "none" }}>
                  <BookCover book={l.book} size="xs" />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 style={{ margin: 0 }}>{l.book.title}</h3>
                  <div className="small muted">{l.book.author}</div>
                  <DueText dueKey={keyFromDbDate(l.dueDate)} />
                </div>
                <StatusChip status={st} />
              </div>

              {p ? (
                <>
                  <div className="small" style={{ marginTop: 8 }}>
                    Halaman <b>{p.lastPage}</b>{l.book.pages ? <> dari {l.book.pages}</> : null} · {p.percent}%
                  </div>
                  <ProgressBar percent={p.percent} />
                </>
              ) : null}

              <ReadingControls
                bookId={l.bookId}
                title={l.book.title}
                totalPages={l.book.pages}
                lastPage={p?.lastPage ?? 0}
                finished={p?.status === "SELESAI"}
              />

              <div className="row" style={{ marginTop: 10, gap: 8 }}>
                <RenewButton loanId={l.id} dueLabel={keyFromDbDate(l.dueDate)} renewLeft={Math.max(0, 2 - l.renewCount)} lamaHari={lamaPinjam} />
                <MoveToReadingButton loanId={l.id} title={l.book.title} />
                <ReturnLoanButton loanId={l.id} title={l.book.title} />
              </div>
            </div>
          );
        })
      )}

      <div className="row between" style={{ marginTop: 18 }}>
        <h2 style={{ margin: 0 }}>Pembaca teratas 🏆</h2>
        <Link href="/dashboard" className="small">Lihat semua</Link>
      </div>
      <div className="card" style={{ marginTop: 8 }}>
        {ringkas.top.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Belum ada yang mencatat bacaan. Jadi yang pertama!</p>
        ) : (
          <ul className="list">
            {ringkas.top.map((r) => (
              <li key={r.userId} className="row">
                <span className={`rank r${r.rank}`}>{r.rank}</span>
                <span style={{ flex: 1 }}>{r.name}{r.userId === user.id ? " (kamu)" : ""}</span>
                {r.finishedCount > 0 && <span className="chip green">{r.finishedCount} buku</span>}
                {r.totalPagesRead > 0 && <span className="chip accent">{r.totalPagesRead} hlm</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {done.length > 0 && (
        <>
          <div className="row between" style={{ marginTop: 18 }}>
            <h2 style={{ margin: 0 }}>Riwayat bacaku</h2>
            <Link href="/riwayat" className="small">Semua</Link>
          </div>
          {/* Default TERTUTUP — yang penting di beranda adalah buku di tangan. */}
          <details data-testid="home-returned-collapse">
            <summary>
              <span>📦 Sudah dikembalikan</span>
              <span className="chip">{done.length} buku</span>
            </summary>
            <div className="inner">
              <ul className="list">
                {done.slice(0, 30).map((l) => {
                  const p = prog.get(l.bookId);
                  return (
                    <li key={l.id}>
                      <b>{l.book.title}</b> <span className="small muted">· {l.book.author}</span>
                      {p?.status === "SELESAI" ? (
                        <> <span className="chip green">✓ Selesai</span></>
                      ) : (
                        <span className="small muted"> · belum ditandai beres</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </details>
        </>
      )}
    </>
  );
}
