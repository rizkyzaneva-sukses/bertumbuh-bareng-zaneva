import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { RENEW_LIMIT } from "@/lib/reading";
import { MAX_ACTIVE_LOANS } from "@/lib/loan-status";
import { getLoanWorkingDays } from "@/lib/settings";

export const metadata = { title: "Panduan" };

export default async function PanduanPage() {
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN";
  const lamaPinjam = await getLoanWorkingDays();

  return (
    <>
      <h1>Panduan 📘</h1>
      <p className="muted">Cara pakai Bertumbuh Bareng Zaneva — pinjam, baca, lanjut, dan balikin.</p>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Ringkasnya</h2>
        <ul className="list">
          <li><b>Sedang baca (di kantor)</b> — untuk buku yang dibaca di kantor dan <b>tetap ditaruh di rak</b>. Tanpa batas waktu, tidak mengurangi stok, tidak makan slot pinjam, dan tanggal mulainya terlihat.</li>
          <li><b>Pinjam (bawa pulang)</b> — khusus buku yang dibawa pulang: maksimal {MAX_ACTIVE_LOANS} buku sekaligus, {lamaPinjam} hari kerja (Ahad tidak dihitung), stok di rak berkurang sampai dikembalikan.</li>
          <li><b>Tidak perlu balikin dulu</b> untuk memperpanjang — jatuh tempo digeser, maksimal {RENEW_LIMIT}×.</li>
          <li><b>Progres baca tersimpan</b> per buku, bukan per peminjaman. Kepotong pindah buku? Lanjut lagi kapan pun.</li>
          <li><b>Selesai</b> ditandai olehmu (klik di app, atau balas <code>1</code> di WA) — bukan otomatis saat buku dikembalikan. Halamannya otomatis jadi halaman terakhir buku.</li>
          <li><b>Buku pribadi</b> (milikmu sendiri) bisa dicatat juga — hanya kamu &amp; admin yang melihat, tanpa pinjam dan tanpa jatuh tempo.</li>
        </ul>
      </div>

      <h2>1. Meminjam buku</h2>
      <div className="card">
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li>Buka menu <b>Buku</b>.</li>
          <li>Cari judul/penulis, atau saring lewat kategori.</li>
          <li>Ketuk <b>Pinjam</b>. Jatuh tempo otomatis dihitung: {lamaPinjam} hari kerja, Ahad dilewati.</li>
        </ol>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Slot penuh ({MAX_ACTIVE_LOANS} buku)? Kembalikan salah satu, atau perpanjang yang ada.
        </p>
      </div>

      <h2>2. Mencatat progres bacaan</h2>
      <div className="card">
        <p>Dua cara, pilih yang paling gampang buatmu:</p>
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li>
            <b>Lewat app</b> — di <Link href="/">Beranda</Link> atau <Link href="/riwayat">Riwayat</Link>, isi
            &ldquo;Terakhir halaman&rdquo; lalu ketuk <b>Simpan</b>. Persentase langsung terlihat.
          </li>
          <li>
            <b>Lewat WhatsApp</b> — saat buku dikembalikan, kamu dapat pertanyaan:
            <div
              className="small"
              style={{
                background: "var(--bg2)",
                borderLeft: "3px solid var(--accent)",
                borderRadius: 8,
                padding: "10px 12px",
                margin: "8px 0",
                whiteSpace: "pre-line",
              }}
            >
              {`Beres bacanya?\nKetik 1 kalau sudah beres\nKetik 2 dan tuliskan halamannya kalau belum — contoh: 2 (50)`}
            </div>
            Balas <code>1</code> kalau tuntas, atau <code>2 (50)</code> kalau baru sampai halaman 50.
          </li>
        </ol>
        <h3>Sudah tuntas?</h3>
        <p className="small" style={{ margin: 0 }}>
          Ketuk <b>✓ Beres baca</b>. Halamannya otomatis jadi halaman terakhir buku (mis. <b>181 dari 181</b>), dan sisa
          halaman yang belum sempat kamu catat ikut terhitung. Mengisi halaman terakhir lalu <b>Simpan</b> juga otomatis
          dianggap selesai.
        </p>
        <h3>Salah catat?</h3>
        <p className="small" style={{ margin: 0 }}>
          Halaman tetap bisa diubah walau buku sudah selesai — di Beranda, atau <Link href="/riwayat">Riwayat</Link> →
          bagian <b>Selesai dibaca</b>. Kalau angkanya diturunkan di bawah halaman terakhir, tanda selesai dilepas (ada
          konfirmasi dulu). Mau membatalkan saja? Ketuk <b>Batalkan selesai</b>.
        </p>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          <b>Contoh cerita:</b> kamu baca Buku A sampai halaman 200, kepotong mau lanjut Buku B, lalu keburu Buku C.
          Semua tercatat sendiri-sendiri. Buka <Link href="/riwayat">Riwayat</Link> → bagian <b>Lanjutkan bacaan</b> →
          tinggal sambung dari halaman terakhir. Tidak ada yang hilang.
        </p>
      </div>

      <h2>3. Memperpanjang (tanpa balikin dulu)</h2>
      <div className="card">
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li>Buka <Link href="/riwayat">Riwayat</Link> (atau Beranda).</li>
          <li>Pada buku yang sedang dipinjam, ketuk <b>Perpanjang (sisa N×)</b>.</li>
          <li>Jatuh tempo digeser {lamaPinjam} hari kerja lagi. Buku tetap di tanganmu.</li>
        </ol>
        <p className="small" style={{ marginTop: 10 }}>
          <b>Kenapa kadang ditolak?</b> Kalau buku itu sedang ditunggu orang lain (semua eksemplar habis dipinjam),
          perpanjangan ditolak supaya adil — yang menunggu dapat giliran. Kamu perlu mengembalikannya dulu.
        </p>
        <p className="small" style={{ marginBottom: 0 }}>
          Batas: maksimal {RENEW_LIMIT}× per peminjaman. Setelah itu harus dikembalikan, nanti bisa pinjam lagi.
        </p>
      </div>

      <h2>4. Mengembalikan buku</h2>
      <div className="card">
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li>Ketuk <b>Balikin</b> di buku yang bersangkutan (Beranda atau Riwayat).</li>
          <li>Atau lewat link yang dikirim di WhatsApp saat jatuh tempo.</li>
          <li>Setelah tercatat kembali, kamu otomatis dapat pertanyaan <b>beres bacanya?</b> di WA.</li>
        </ol>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Buku kembali ke rak <b>tidak sama dengan</b> selesai dibaca. Kalau kamu balas <code>2 (50)</code>, buku tetap
          tersedia untuk dipinjam orang lain, tapi bacaanmu tercatat sampai halaman 50 dan bisa dilanjutkan nanti.
        </p>
      </div>

      <h2>5. Sedang baca di kantor (tanpa dibawa pulang)</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Mau baca buku perusahaan di kantor lalu taruh lagi di rak? <b>Tidak perlu pinjam</b> — pakai tombol <b>Sedang baca</b>.
        </p>
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li>Buka menu <b>Buku</b> (atau halaman detail bukunya) lalu ketuk <b>Sedang baca</b>.</li>
          <li>Buku <b>tetap berstatus tersedia di rak</b>, tidak mengurangi stok, tanpa batas waktu, dan tidak memakai jatah {MAX_ACTIVE_LOANS} buku pinjaman.</li>
          <li>Bukunya langsung tampil di <Link href="/">Beranda</Link> dan <Link href="/riwayat">Riwayat</Link> lengkap dengan <b>tanggal mulai baca</b> — tinggal catat halaman harian seperti biasa.</li>
          <li>Kalau suatu saat ingin dibawa pulang, tinggal ketuk <b>Pinjam bawa pulang</b>; progres halamanmu otomatis lanjut.</li>
          <li>Kalau sudah tuntas, ketuk <b>✓ Beres baca</b>. Mau berhenti baca sebelum tuntas? Ketuk <b>Berhenti baca</b> (catatan halamanmu tetap aman).</li>
        </ol>
      </div>

      <h2>6. Buku pribadi</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Punya buku sendiri di rumah? Bacaannya bisa dicatat juga, supaya ikut terhitung di dashboard.
        </p>
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li>Buka menu <b>Buku</b> → tab <Link href="/buku?jenis=pribadi"><b>Pribadiku</b></Link>.</li>
          <li>Ketuk <b>Tambah buku pribadi</b>, isi judul, penulis, dan jumlah halaman, lalu <b>Simpan</b>.</li>
          <li>Bukunya muncul di bagian <b>Buku pribadiku</b> di Beranda &amp; Riwayat. Catat halaman dan <b>Beres baca</b> seperti biasa.</li>
        </ol>
        <ul className="list" style={{ marginTop: 10 }}>
          <li><b>Hanya kamu &amp; admin</b> yang bisa melihat bukunya. Anggota lain tidak melihatnya di rak.</li>
          <li><b>Tidak perlu dipinjam</b> — tanpa jatuh tempo, tidak perlu dikembalikan, tidak ada pengingat WA, dan tidak memakai jatah {MAX_ACTIVE_LOANS} buku pinjaman.</li>
          <li><b>Tetap masuk ranking</b> — halaman &amp; buku tuntasnya dihitung untukmu. Orang lain hanya melihat tulisan &ldquo;Buku pribadi&rdquo;, bukan judulnya.</li>
          <li><b>Edit atau hapus</b> — buka detail bukunya → <b>Edit buku pribadi</b> / <b>Hapus</b>.</li>
        </ul>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Isi jumlah halamannya, ya. Tanpa itu persentase tidak bisa dihitung dan buku tidak bisa otomatis selesai.
        </p>
      </div>

      <h2>7. Arti angka di Dashboard</h2>
      <div className="card">
        <ul className="list">
          <li><b>Judul buku</b> — jumlah judul buku perusahaan di rak (buku pribadi tidak dihitung).</li>
          <li><b>Sedang dipinjam</b> — transaksi pinjaman yang belum kembali.</li>
          <li><b>Halaman hari ini</b> — jumlah halaman yang dicatat semua karyawan hari ini.</li>
          <li><b>Terlambat</b> — lewat jatuh tempo dan belum dikembalikan.</li>
        </ul>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Ranking diurutkan dari jumlah <b>buku tuntas</b>; kalau sama, dari <b>hlm total</b> — semua halaman yang
          sudah kamu baca. Buku yang tuntas dihitung penuh sampai halaman terakhir. Kalau kamu balas{" "}
          <code>2 (50)</code>, buku itu belum tuntas, tapi 50 halamannya tetap masuk hlm total.
        </p>
      </div>

      <h2>8. Usulkan buku &amp; notifikasi</h2>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Usul lewat WhatsApp</h3>
        <p className="muted small" style={{ margin: "0 0 8px" }}>
          Kirim ke nomor <b>Zaneva Official</b> dengan awalan <code>#usul</code>:
        </p>
        <pre style={{ background: "var(--bg2)", padding: 10, borderRadius: 10, fontSize: ".82rem", overflowX: "auto", margin: 0 }}>
{`#usul Atomic Habits
#usul Atomic Habits https://shopee.co.id/...`}
        </pre>
        <p className="muted small" style={{ margin: "8px 0 0" }}>
          Judul saja cukup. Link toko boleh ditambahkan di belakangnya — membantu admin cek harga &amp; edisi.
          Bot akan membalas bahwa usulanmu tercatat, dan kamu dikabari lagi kalau bukunya sudah masuk rak.
        </p>

        <h3>Usul dari dalam app</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Buka <b>Profil</b> → <b>💡 Usulkan buku</b>. Riwayat usulanmu terlihat di situ beserta statusnya
          (Baru / Dipertimbangkan / Sudah dibeli).
        </p>

        <h3>Notifikasi buku baru</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Buka <b>Profil</b> → <b>Notifikasi</b> → <b>Aktifkan notifikasi</b> → <b>Izinkan</b>.
          Setelah aktif, kamu dapat kabar di HP setiap ada buku baru — gratis, tanpa WA.
          <br />
          <b>iPhone:</b> wajib dipasang dulu lewat Safari → Bagikan → <b>Tambah ke Layar Utama</b> (iOS 16.4+).
        </p>
      </div>

      {isAdmin && (
        <>
          <h2>9. Khusus admin</h2>
          <div className="card">
            <ul className="list">
              <li><b>Tambah buku</b> — Profil → Panel admin → tab <b>Buku</b>. Kategori <b>wajib dipilih dari daftar</b>, jangan diketik bebas, supaya rak tidak pecah jadi puluhan label. Setiap buku baru otomatis memicu <b>notifikasi ke semua anggota</b>.</li>
              <li><b>Buku perusahaan / pribadi</b> — di form buku, pilih <b>Perusahaan</b> atau <b>Pribadi · nama orangnya</b>. Admin melihat semua buku pribadi (label <b>Pribadi · nama</b>, bisa disaring lewat <b>Semua jenis</b>). Mengubah buku perusahaan jadi pribadi ditolak selama masih ada yang meminjam.</li>
              <li><b>Rekap usulan buku</b> — Panel admin → tab <b>Usulan</b>. Tekan <b>Sudah dibeli</b>, peminta otomatis dikabari lewat WA.</li>
              <li><b>Tambah anggota/admin</b> — Panel admin → tab <b>User</b> → form <b>Tambah pengguna</b>. Password sementara diberikan sistem, kirimkan ke orangnya.</li>
              <li><b>Catat kondisi buku</b> — saat menandai dikembalikan, pilih <i>Baik / Rusak ringan / Rusak berat / Hilang</i>. Hanya <b>Hilang</b> yang mengurangi stok; anggota tidak bisa mencatat rusak/hilang, itu khusus admin.</li>
              <li><b>Pantau keterlambatan</b> — Panel admin → tab <b>Pinjam</b>. Rekap harian juga dikirim ke WA admin sekali sehari.</li>
              <li><b>Halaman panduan ini</b> hanya butuh login, tidak perlu admin.</li>
            </ul>
            <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
              Catatan: pertanyaan WA &ldquo;beres bacanya?&rdquo; dan usulan <code>#usul</code> dibaca lewat <b>polling</b> ke sesi WAHA, bukan webhook —
              sesi <code>tehayu</code> sudah dipakai alur order gudang lewat n8n, jadi konfigurasinya sengaja tidak diubah.
            </p>
          </div>
        </>
      )}

      <h2>Masih bingung?</h2>
      <div className="card">
        <p style={{ margin: 0 }}>
          Tanya admin lewat WhatsApp. Sebutkan judul bukunya biar cepat ditelusuri.
        </p>
      </div>

      <h2>Bawa panduannya offline</h2>
      <div className="card">
        <p className="muted small" style={{ marginTop: 0 }}>
          Versi PDF bergambar — bisa dibuka tanpa internet, cocok dikirim ke teman yang baru gabung.
        </p>
        <a className="btn sm" href="/panduan.pdf" download data-testid="unduh-panduan">
          ⬇️ Unduh panduan (PDF)
        </a>
      </div>
    </>
  );
}
