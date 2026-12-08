import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth";
import { displayPhone } from "@/lib/phone";
import { SEED_ADMIN_PHONES } from "@/lib/seed";
import { BulkAdd, AddUser, UserList } from "@/components/AdminUsers";

export const metadata = { title: "Admin · Pengguna" };

export default async function AdminPengguna() {
  const me = await requireAdminPage();
  const users = await prisma.user.findMany({ orderBy: [{ role: "asc" }, { name: "asc" }] });
  return (
    <>
      <AddUser />
      <BulkAdd />
      <h2>Data pengguna ({users.length})</h2>
      <p className="muted small">Password sementara tampil di sini sampai orangnya mengganti passwordnya sendiri. Jaga kerahasiaan halaman ini.</p>
      <p className="muted small">
        <b>Nonaktifkan</b> dipakai untuk orang yang sudah keluar: login dikunci, tidak dihitung di statistik &amp; papan lomba,
        tidak diingatkan di grup WA — tapi riwayat bacanya tetap utuh. <b>Hapus</b> menghilangkan riwayat, jadi pakai hanya kalau memang salah input.
      </p>
      <UserList
        users={users.map((u) => ({
          id: u.id, name: u.name, phone: u.phone, display: displayPhone(u.phone), role: u.role,
          mustChangePassword: u.mustChangePassword, tempPassword: u.tempPassword,
          protectedUser: SEED_ADMIN_PHONES.includes(u.phone), isSelf: u.id === me.id,
          active: u.active,
        }))}
      />
    </>
  );
}
