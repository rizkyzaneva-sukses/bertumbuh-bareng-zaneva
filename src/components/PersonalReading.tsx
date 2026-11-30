import Link from "next/link";
import { prisma } from "@/lib/db";
import { ReadingControls } from "./ReadingControls";

export async function PersonalReading({ userId, filter }: { userId: string; filter?: "belum" | "selesai" | "semua" }) {
  const books = await prisma.book.findMany({
    where: { ownerId: userId, archivedAt: null },
    select: { id: true, title: true, author: true, pages: true,
      progresses: { where: { userId }, select: { lastPage: true, status: true } } },
    orderBy: { title: "asc" },
  });
  const shown = books.filter((b) => {
    const finished = b.progresses[0]?.status === "SELESAI";
    return filter === "selesai" ? finished : filter === "belum" ? !finished : true;
  });
  return (
    <section>
      <h2>Buku pribadiku</h2>
      {shown.length === 0 && <p className="muted">{books.length ? "Tidak ada buku pribadi dengan status ini." : <Link href="/buku?jenis=pribadi">Tambah buku pribadi</Link>}</p>}
      {shown.map((b) => (
        <div className="card" key={b.id}>
          <span className="chip">Pribadi</span>
          <h3><Link href={`/buku/${b.id}`}>{b.title}</Link></h3>
          <div className="small muted">{b.author}</div>
          <ReadingControls bookId={b.id} title={b.title} totalPages={b.pages}
            lastPage={b.progresses[0]?.lastPage ?? 0} finished={b.progresses[0]?.status === "SELESAI"} />
        </div>
      ))}
    </section>
  );
}
