# /auto-schedule memakai tata letak dua panel — konvensi baru di repo ini

Tanggal: 2026-09-06
Status: **digantikan** oleh [ADR-0028](0028-workspace-menyerap-auto-schedule.md) (2026-09-18), dan halaman yang diaturnya **sudah dihapus** (2026-09-21 — lihat "Penghapusan /auto-schedule" di ADR-0028). Tata letak dua panel di bawah tidak lagi berlaku untuk apa pun; catatan pengukuran `react-resizable-panels` v4 di bagian bawah tetap dibaca sebagai catatan sejarah, karena itulah alasan panel Workspace dipatok mati.

## Konteks

Sejak lahir, `/auto-schedule` memakai pola yang sama dengan seluruh dashboard: satu tabel
datar, satu baris per Content × platform, dengan aksi di kolom paling kanan. Pola ini
bekerja, tetapi gagal menjawab pertanyaan yang sebenarnya ditanyakan staf: **Content mana
yang belum selesai disalin?** Karena satu Content muncul sebagai dua baris terpisah (satu
untuk Threads, satu untuk Shopee), daftar itu terbaca seperti ada dua pekerjaan berbeda
padahal itu satu Content.

Di saat yang sama, tidak ada satu pun layout dua panel di repo ini. Pola
daftar–rincian yang ada justru **tabel + `Drawer` dari kanan**
(`components/product-registry-drawer.tsx`, `components/product-detail-drawer.tsx`), dan
setiap halaman lain memakainya. Jadi keputusan ini menciptakan konvensi baru, dan karena
itulah ia dicatat.

## Keputusan

`/auto-schedule` dipecah menjadi **dua panel yang lebarnya bisa digeser**:

- **Kiri** — daftar, satu kartu per **Content** (bukan per pasangan Content × platform).
  Setiap kartu menampilkan preview Content di kiri dan status tiap platform tujuan di
  kanan.
- **Kanan** — rincian Content yang dipilih, beserta **semua** aksinya.

Tiga hal yang mengikuti dari pembagian itu:

1. **Aksi pindah ke kanan.** Baris kiri murni navigasi. Satu-satunya tempat keputusan
   diambil adalah kartu kanan, sehingga panel kiri bisa dipersempit tanpa kehilangan
   fungsi.
2. **Persetujuan massal dihapus.** Yang dipilih kini adalah Content, tetapi yang
   disetujui adalah Content × platform — sehingga kotak centang di baris kiri kehilangan
   tempatnya. Kapasitas antrean masih kecil, dan satu klik untuk menyetujui seluruh
   antrean akan mengirim semuanya ke mesin tanpa tinjauan caption per baris.
   Keputusan ini mudah dibalik kalau antrean kelak tumbuh.
3. **Panel kanan punya keadaan dasar.** Saat belum ada Content yang dipilih, ia
   menampilkan ringkasan metrik (jumlah per status, sebaran per platform) — bukan
   kotak kosong. Memilih Content **menggantinya**, dengan tombol kembali.

## Mengapa bukan Drawer

`Drawer` — pola yang sudah ada — akan menyembunyikan daftar saat rincian terbuka. Untuk
pekerjaan ini daftar dan rincian perlu terlihat **bersamaan**: yang dibandingkan staf
adalah "Content ini vs Content itu", dan menutup daftar setiap kali melihat rincian
menghancurkan perbandingan itu.

## Mengapa menambah dependensi

`react-resizable-panels` belum terpasang (`components/ui/resizable.tsx` tidak ada; tidak
ada di `package.json` maupun lockfile). Menambahkannya lewat
`pnpm dlx shadcn@latest add resizable` adalah jalur yang disetujui aturan repo
(CLAUDE.md: komponen UI wajib 100% shadcn native). Alternatifnya — grid dengan rasio
tetap — lebih sederhana tetapi tidak bisa digeser, dan yang diminta memang panel yang
bisa digeser.

## Batasan yang diterima

- **Tinggi dipatok satu layar.** Yang bergulir adalah isi kartu, bukan halaman. Kalau
  halaman ikut bergulir, kedua panel bergerak bersamaan dan gagang geser kehilangan
  maknanya.
- **Di bawah 768px, panel bertumpuk** — kiri penuh, memilih Content menggantikan
  tampilannya dengan kanan. Dua panel berdampingan di layar sempit membuat keduanya tak
  terbaca.
- **Ini bukan preseden otomatis untuk halaman lain.** Sampai ada alasan yang sama
  kuatnya (daftar dan rincian harus terlihat bersamaan), halaman lain tetap memakai
  tabel + `Drawer`.

## Ukuran panel: ukuran awal datang dari `defaultLayout`, bukan dari min/max

Diukur langsung di browser pada `react-resizable-panels` v4, bukan disimpulkan dari
dokumentasi:

- `defaultSize` **diabaikan**.
- `minSize` **tidak berlaku sebagai batas** — ia mematikan panel pada ukuran itu
  sendiri. `minSize="25%"` menghasilkan panel 25% yang tidak bisa digeser sama sekali.
- Yang bekerja: `defaultLayout` pada grup, berupa peta `id panel → nilai`, dengan `id`
  yang sama pada tiap panel. Nilai itu juga yang dipakai untuk menyimpan ukuran antar
  kunjungan.

Karena itu panel sengaja **tanpa** `minSize`/`maxSize`. Konsekuensinya: panel bisa
digeser sampai salah satu nyaris tak terlihat. Itu lebih baik daripada panel yang
terkunci, dan ukuran selalu bisa dikembalikan dengan menggeser lagi. Catatan ini ada
supaya pembaca berikutnya tidak "memperbaiki" keadaan dengan menambahkan min/max
kembali — itulah tepatnya yang mematikan geseran.
