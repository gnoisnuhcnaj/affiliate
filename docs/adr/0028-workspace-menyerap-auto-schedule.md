# Workspace tiga panel menggantikan halaman /auto-schedule

Tanggal: 2026-09-18
Status: diterima — menggantikan tata letak pada [ADR-0024](0024-tata-letak-dua-panel-auto-schedule.md), melonggarkan susunan panel kanan pada [ADR-0025](0025-susunan-panel-kanan-auto-schedule.md)

## Konteks

Dua halaman tumbuh menuju tempat yang sama. `/content` adalah galeri tempat Content lahir
dan disunting; `/auto-schedule` adalah tempat Content dipublikasikan. Operator berpindah
dua kali untuk satu pekerjaan — melihat foto di satu halaman, menulis caption di halaman
lain — dan tidak ada satu pun layar yang menunjukkan keduanya sekaligus.

ADR-0024 memecah `/auto-schedule` menjadi dua panel yang lebarnya bisa digeser dan
menyebut dirinya "konvensi baru di repo ini", dengan catatan tegas: **bukan preseden
otomatis untuk halaman lain**. Keputusan di bawah memperluas pola itu ke `/content`,
dan sekaligus membalik dua hal yang ADR itu tetapkan.

## Keputusan

`/content` menjadi galeri **plus** sebuah **Workspace** tiga panel. Galeri tetap keadaan
awal halaman; menekan thumbnail membuka Workspace dengan Content itu terpilih, lewat morph
dari kartu yang ditekan.

- **Kiri** — seluruh library, satu kartu per Content: thumbnail kecil + empat chip status
  platform. Urut terbaru dulu.
- **Tengah** — kartu 9:16 satu Content, beserta strip slide di kirinya.
- **Kanan** — tiga tab: Overview (masih kosong), Auto Schedule, dan Edit.

`/auto-schedule` **dipertahankan** sebagai jaring pengaman sampai Workspace terbukti aman,
lalu dihapus. Selama masa itu ia tidak disentuh — pembekuannya disengaja, supaya jaringnya
benar-benar jaring.

### Panel fixed, bukan resizable

Tiga panel dipatok **18 / 56 / 26** dan tidak bisa digeser. Ini membalik ADR-0024.

Alasannya bukan selera: seluruh kelas masalah yang ADR-0024 catat lenyap bersama
geserannya. `defaultSize` diabaikan, `minSize` mematikan geseran, `defaultLayout` hanya
berlaku bila jumlah kuncinya persis sama dengan jumlah panel, dan persistensi harus
ditulis tangan ke `localStorage`. Panel kiri sekarang tinggal kartu kecil satu kolom —
tidak ada isi yang perlu digeser untuk membacanya.

Konsekuensi yang diterima: proporsi salah tidak bisa diperbaiki operator, hanya lewat
kode. Karena itu angkanya **wajib diukur ulang di peramban** setelah panel jadi, mengikuti
peringatan ADR-0025 — jangan menebak.

### Carousel terkunci satu Content

Di `/content` lama, `products` berisi **seluruh library** dan panah/swipe memindahkan
Content, bukan slide. Di Workspace, panjang array itu **satu**: berpindah Content hanya
lewat panel kiri. Strip slide di kiri kartu menjadi satu-satunya navigasi di dalam satu
Content, dan tombol panah, swipe antar-Content, pagination, serta tombol Edit di kartu
dihapus.

Ini menghapus dua sumber kebenaran: sebelumnya embla dan state pilihan bisa menunjuk
Content yang berbeda, dan panel kanan tidak punya cara tahu mana yang benar.

### Yang dihapus dari halaman ini

- **Quick Report** — dihapus total (keputusan operator). Pelaporan Unggahan non-TikTok
  memang sudah punya jalurnya sendiri: tombol Post per platform di tab Auto Schedule,
  dengan pilihan Auto dan Manual, yang mencatat Unggahan lewat `createUnggahan` yang sama.
- **Tab List** dari baris kontrol; `ContentTableView` dipertahankan tapi kehilangan pintu
  masuknya di halaman ini.
- **Tombol Caption Template** — konsekuensinya dicatat di ADR-0030.

## Mengapa bukan satu halaman baru

Route baru akan memaksa operator memilih halaman sebelum tahu apa yang mau dikerjakan.
Galeri sudah menjadi pintu masuk alaminya: orang mengenali Content dari fotonya, bukan dari
kodenya.

## Batasan yang diterima

- **Layar sempit tidak diurus.** Tiga panel dengan editor materi tidak punya bentuk yang
  masuk akal di 400px. Ini dicatat sebagai batasan, bukan dibangun setengah — tiket
  tersendiri bila ada data pemakaian yang menuntut.
- **Sidebar menjadi rail ikon** agar Workspace dapat lebar. Ini berlaku di seluruh
  dashboard, bukan hanya `/content`.
- **Instagram tidak muncul di panel status.** Ia ada di registry Unggahan tetapi bukan
  platform tujuan Auto Schedule, jadi Unggahan Instagram hanya terlihat di `/uploaded`.
- **Celah akses selama transisi.** `/auto-schedule` tetap tunduk pada Akses Halaman
  (ADR-0011) sedangkan tab di `/content` tidak; kunci `/auto-schedule` yang sudah ada
  dipakai untuk menggerbangi tab itu sampai halaman lamanya dihapus.
