# 02 — Chrome halaman: sidebar rail, judul dihapus, satu baris kontrol

**What to build:** Halaman Content bersiap menampung tiga panel: ia melepaskan hal-hal yang
memakan ruang tanpa memberi informasi. Judul halaman dan subheadingnya hilang — sidebar
sudah mengatakan di mana kita berada. Sidebar dashboard mengecil menjadi rail ikon, dan itu
berlaku di seluruh aplikasi, bukan hanya halaman ini.

Baris kontrolnya menjadi satu: tombol pilih tampilan (Gallery/List) menyusut jadi ikon saja
dan duduk sejajar dengan tombol tambah Content dan seluruh filter, dalam satu baris yang
membungkus sendiri saat layar sempit. Tab List tetap bisa dibuka — ia hanya berhenti memakan
lebar sebagai dua tab berlabel.

**Blocked by:** None — can start immediately

**Status:** selesai — QC: sidebar 64px, judul hilang, tanpa overflow

- [x] Judul halaman dan subheading tidak lagi tampil
- [x] Sidebar menampilkan ikon saja, dan keadaan itu berlaku di seluruh halaman dashboard
- [x] Tombol pilih tampilan Gallery/List tetap berfungsi tetapi tampil sebagai ikon tanpa
      label teks
- [x] Tombol tambah Content duduk sejajar dengan tombol pilih tampilan pada baris yang sama
- [x] Seluruh filter (cari, brand, PIC, metode, reset, penghitung) tetap berfungsi dan
      berada pada baris yang sama, membungkus saat lebar tidak cukup
- [x] Tidak ada elemen yang meluber secara horizontal pada 1280px
- [x] `pnpm lint` dan pemeriksaan tipe bersih
- [x] Diverifikasi di peramban (QC), bukan hanya dari kode
