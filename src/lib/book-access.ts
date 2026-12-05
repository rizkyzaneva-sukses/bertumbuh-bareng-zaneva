import type { Prisma, Role } from "../generated/prisma/client";

export type BookViewer = { id: string; role?: Role };
export const COMPANY_BOOKS = { ownerId: null } as const;

/**
 * Bos: hanya pemilik dan admin yang boleh melihat buku pribadi, termasuk di
 * hasil pencarian.
 *
 * Des 2026 — diperluas: buku pribadi bisa DIBAGIKAN ke orang tertentu lewat
 * tabel `BookAccess` (mis. Modul WCM untuk Bos + Risma yang rolenya MEMBER).
 */
export function visibleBooks(viewer: BookViewer): Prisma.BookWhereInput {
  if (viewer.role === "ADMIN") return {};
  return {
    OR: [COMPANY_BOOKS, { ownerId: viewer.id }, { access: { some: { userId: viewer.id } } }],
  };
}

/**
 * Boleh lihat buku ini atau tidak.
 *
 * `shared` = id orang yang sudah diberi akses lewat `BookAccess`. Pemanggil
 * yang hanya punya `ownerId` boleh mengosongkannya — hasilnya sama seperti
 * perilaku lama (pemilik + admin).
 */
export function canSeeBook(ownerId: string | null, viewer?: BookViewer, shared?: string[]) {
  if (ownerId === null) return true;
  if (viewer?.role === "ADMIN") return true;
  if (ownerId === viewer?.id) return true;
  return Boolean(viewer && shared?.includes(viewer.id));
}
