import Link from "next/link";
import { PersonalBookForm } from "@/components/PersonalBookForm";
import { COMPANY_BOOKS, visibleBooks } from "@/lib/book-access";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { MAX_ACTIVE_LOANS } from "@/lib/loans";
import { RAK_FILTER } from "@/lib/archive";
import { getLoanWorkingDays } from "@/lib/settings";
import { displayPhone } from "@/lib/phone";
import { Catalog } from "@/components/Catalog";

export const metadata = { title: "Rak Buku" };
export const dynamic = "force-dynamic";

export default async function BukuPage({ searchParams }: { searchParams: Promise<{ jenis?: string }> }) {
  const user = await requireUser();
  const personal = (await searchParams).jenis === "pribadi";
  const isAdmin = user.role === "ADMIN";
  const scope = personal ? (isAdmin ? { ownerId: { not: null } } : { ownerId: user.id }) : COMPANY_BOOKS;
  const [books, active, officeReadings, lamaPinjam] = await Promise.all([
    // Hanya buku yang ADA DI RAK. Buku arsip punya halamannya sendiri di Panel
    // Admin, jadi tidak ikut muncul ke anggota.
    prisma.book.findMany({ where: { ...RAK_FILTER, ...visibleBooks(user), ...scope }, include: { owner: { select: { name: true, phone: true } } }, orderBy: { title: "asc" } }),
    prisma.loan.findMany({
      where: { returnedAt: null, book: COMPANY_BOOKS },
      select: { bookId: true, userId: true, user: { select: { name: true, phone: true } } },
    }),
    personal
      ? Promise.resolve([])
      : prisma.readingProgress.findMany({
          where: { readingSince: { not: null }, book: { ...RAK_FILTER, ...COMPANY_BOOKS } },
          select: { bookId: true, userId: true, user: { select: { name: true, phone: true } } },
          orderBy: { readingSince: "asc" },
        }),
    getLoanWorkingDays(),
  ]);
  const mine = new Set(active.filter((l) => l.userId === user.id).map((l) => l.bookId));
  const borrowerPairs = new Set(active.map((l) => `${l.userId}:${l.bookId}`));
  const readingMine = new Set(
    officeReadings.filter((r) => r.userId === user.id && !mine.has(r.bookId)).map((r) => r.bookId),
  );
  const officeReaders = new Map<string, string[]>();
  for (const r of officeReadings) {
    if (borrowerPairs.has(`${r.userId}:${r.bookId}`)) continue;
    const who = r.user.name.trim() || displayPhone(r.user.phone);
    const list = officeReaders.get(r.bookId) ?? [];
    if (!list.includes(who)) list.push(who);
    officeReaders.set(r.bookId, list);
  }
  const taken = new Map<string, number>();
  // Siapa yang sedang memegang tiap buku — pertanyaan "buku A dipinjam siapa?"
  // harus terjawab langsung di rak, bukan harus buka Dashboard lalu cari tab.
  const holders = new Map<string, string[]>();
  for (const l of active) {
    const who = l.user.name.trim() || displayPhone(l.user.phone);
    const list = holders.get(l.bookId) ?? [];
    if (!list.includes(who)) list.push(who);
    holders.set(l.bookId, list);
    taken.set(l.bookId, (taken.get(l.bookId) ?? 0) + 1);
  }
  return (
    <>
      <h1>Rak Buku 📚</h1>
      <div className="tabs" aria-label="Jenis buku">
        <Link href="/buku" className={!personal ? "on" : ""}>Perusahaan</Link>
        <Link href="/buku?jenis=pribadi" className={personal ? "on" : ""}>{isAdmin ? "Pribadi" : "Pribadiku"}</Link>
      </div>
      {personal ? (
        <PersonalBookForm ownerId={user.id} />
      ) : (
        <p className="muted">
          <b>Sedang baca</b> untuk baca di kantor (buku tetap di rak, tanpa batas waktu), atau <b>Pinjam</b> untuk dibawa pulang ({lamaPinjam} hari kerja, maks {MAX_ACTIVE_LOANS} buku).
        </p>
      )}
      <Catalog
        key={String(personal)}
        personal={personal}
        lamaHari={lamaPinjam}
        isAdmin={user.role === "ADMIN"}
        slotsFull={mine.size >= MAX_ACTIVE_LOANS}
        books={books.map((b) => ({
          id: b.id, title: b.title, author: b.author, pages: b.pages, category: b.category, synopsis: b.synopsis, stock: b.stock,
          coverUrl: b.coverUrl, ownerLabel: b.owner ? (isAdmin ? `Pribadi · ${b.owner.name || displayPhone(b.owner.phone)}` : "Pribadi") : null,
          available: Math.max(0, b.stock - (taken.get(b.id) ?? 0)),
          mine: mine.has(b.id),
          readingMine: readingMine.has(b.id),
          holders: holders.get(b.id) ?? [],
          officeReaders: officeReaders.get(b.id) ?? [],
        }))}
      />
    </>
  );
}
