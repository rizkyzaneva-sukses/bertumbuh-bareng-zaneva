import type { Prisma, Role } from "../generated/prisma/client";

export type BookViewer = { id: string; role?: Role };
export const COMPANY_BOOKS = { ownerId: null } as const;

/** Bos: hanya pemilik dan admin yang boleh melihat buku pribadi, termasuk di hasil pencarian. */
export function visibleBooks(viewer: BookViewer): Prisma.BookWhereInput {
  return viewer.role === "ADMIN" ? {} : { OR: [COMPANY_BOOKS, { ownerId: viewer.id }] };
}

export function canSeeBook(ownerId: string | null, viewer?: BookViewer) {
  return ownerId === null || viewer?.role === "ADMIN" || ownerId === viewer?.id;
}
