/**
 * Satu sumber kebenaran untuk "orang yang masih dihitung".
 *
 * Bos (Des 2026): orang yang sudah keluar dari Zaneva (contoh: Teguh) tidak
 * dihapus supaya riwayat bacanya utuh, tapi harus berhenti muncul di mana-mana
 * — grup INFO BACA BUKU, daftar "belum baca", statistik, ranking, papan lomba,
 * dan push notification.
 *
 * Sebelum kolom `User.active` ada, tiap tempat punya caranya sendiri dan skrip
 * cron memakai daftar nama hardcoded. Sekarang semua query yang berarti
 * "semua anggota" WAJIB memakai `USER_AKTIF` ini. Halaman admin sengaja TIDAK
 * memakainya — admin perlu melihat akun nonaktif untuk mengaktifkan kembali.
 */
export const USER_AKTIF = { active: true } as const;

/** Prisma `where` untuk user aktif + id tertentu (dipakai di filter relasi). */
export const userAktif = (id?: string) => (id ? { id, active: true } : { active: true });
