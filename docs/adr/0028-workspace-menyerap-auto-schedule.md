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
- **Kanan** — tiga tab: Overview (isinya di ADR-0096), Auto Schedule, dan Edit.

`/auto-schedule` **dipertahankan** sebagai jaring pengaman sampai Workspace terbukti aman,
lalu dihapus. Selama masa itu ia tidak disentuh — pembekuannya disengaja, supaya jaringnya
benar-benar jaring.

**Penghapusan itu sudah terjadi (2026-09-21).** Lihat "Penghapusan /auto-schedule" di bawah.

### Panel fixed, bukan resizable

Tiga panel dipatok **18 / 56 / 26** dan tidak bisa digeser. Ini membalik ADR-0024.
*(Angka kirinya direvisi jadi 15% pada 2026-09-19 — lihat "Revisi panel kiri" di bawah.)*

Alasannya bukan selera: seluruh kelas masalah yang ADR-0024 catat lenyap bersama
geserannya. `defaultSize` diabaikan, `minSize` mematikan geseran, `defaultLayout` hanya
berlaku bila jumlah kuncinya persis sama dengan jumlah panel, dan persistensi harus
ditulis tangan ke `localStorage`. Panel kiri sekarang tinggal kartu kecil satu kolom —
tidak ada isi yang perlu digeser untuk membacanya.

Konsekuensi yang diterima: proporsi salah tidak bisa diperbaiki operator, hanya lewat
kode. Karena itu angkanya **wajib diukur ulang di peramban** setelah panel jadi, mengikuti
peringatan ADR-0025 — jangan menebak.

### Hasil ukur (2026-09-18, diukur di peramban)

Diukur pada tinggi 900px, dengan sidebar sudah menjadi rail ikon:

| Viewport | Kiri | Tengah | Kanan | Kartu | Strip |
|---|---|---|---|---|---|
| 1280 | 222px (18.0%) | 690px (56.0%) | 296px (24.0%) | 442×786, rasio 0.563 | 144px |
| 1440 | 251px (18.0%) | 780px (56.0%) | 338px (24.3%) | 442×786 | 144px |
| 1680 | 294px (18.0%) | 914px (56.0%) | 400px (24.5%) | 442×786 | 144px |

Rasio kartu **0.563 = 9/16 persis** di ketiga lebar, tanpa overflow halaman maupun panel.
Angka 18/56/26 yang dipatok di atas karena itu **tidak perlu diubah** — yang dicatat di
sini adalah hasil ukurnya, supaya pembaca berikutnya tidak mengukurnya lagi dari nol.
*(Sehari kemudian angka kiri itu memang diubah — bukan karena rasio kartunya salah,
tapi karena panel kiri punya kelebihan ruang untuk isinya. Lihat bagian berikutnya.)*

### Revisi panel kiri (2026-09-19): 18% → 15%

Operator menilai panel kiri terlalu lebar untuk isinya (satu kartu per baris), dan
menyempitkannya dua kali. Yang membatasi bukan baris chip platform — empat ikon 14px
butuh ~96px dan masih lega sampai ~11% — melainkan **baris bawah kartu**: ID Content dan
badge metode harus muat sebaris, dan badge tidak pernah menyusut.

Diukur, badge terlebar adalah "Re-edit Asset" (74px), plus kode (41px), gap (8px) dan
padding overlay (32px) = **155px thumbnail**. 14% memberi 148px dan memotong 001-S jadi
"00…"; 15% memberi 162px dan bertahan. **Ukur ulang sebelum menurunkannya lagi.**

| Viewport | Kiri | Thumbnail | Tengah | Kanan | Kartu |
|---|---|---|---|---|---|
| 1470 | 204px (13.9%) | 162px | 657px | 450px | 428×760 |

Karena panel kanan `flex-1`, setiap piksel yang dipotong dari kiri berpindah ke kanan;
panel tengah tidak terpengaruh karena lebarnya dikunci `--workspace-centre`.

Dua hal yang hanya terlihat karena diukur, dan sudah diperbaiki:

- **Tinggi kartu tidak boleh dihitung dari viewport.** `h-full` saja tidak cukup: rantai
  tingginya putus di setiap induk yang `items-center`, karena anak flex yang di-center
  tidak meregang dan tingginya jatuh ke default aspect-ratio (terukur 1340px di dalam
  panel 786px). Yang bekerja: `items-stretch` pada panel tengah, `h-full` pada baris
  carousel, dan satu kelas untuk pembungkus luar `CarouselContent` — yang sebelumnya
  tidak menerima kelas sama sekali, sehingga `h-full` tidak punya jalan masuk.
- **Strip slide membaca `extraFilenames`, bukan `slideFilenames`.** Keduanya ada dan
  artinya berbeda: yang pertama slot milik produk (yang dibaca `CarouselBody`), yang
  kedua daftar slide galeri. Mengisi yang salah membuat strip tidak pernah muncul dan
  slide 2..N tidak terjangkau.

### Yang membawa morph adalah KARTU, bukan panel

*(Ditambahkan 2026-09-19, setelah dua percobaan gagal.)*

Morph-nya memakai shared layout Motion: satu `layoutId` dipasang di dua elemen — trigger
(thumbnail galeri) dan tujuan. Elemen yang membawa id itu **adalah** yang terbang.

Dua percobaan pertama salah menaruhnya:

1. Di **kotak dialog**. Kotak itu selebar viewport, jadi seluruh Workspace — ketiga
   panelnya — tumbuh dari satu thumbnail. Saat ditutup, seluruhnya menyusut jadi thumbnail.
2. Di **panel tengah**. Panel itu ber-border, ber-padding, dan ber-`bg-background`. Diukur
   per-frame: panel mencapai opacity 1.00 saat baru 75% skala, jadi yang pertama ditangkap
   mata adalah kotak putih muncul mendadak, bukan foto membesar.

Yang benar: id di **kotak kartunya sendiri** (9:16, setinggi panel). Diukur, kartu dan
thumbnail lalu bergerak sebagai satu kotak — selisih 1px sepanjang penerbangan.

Dua konsekuensi yang tidak terlihat sampai diukur:

- **Chrome harus jadi SAUDARA kartu, bukan pembungkusnya.** Opacity induk mengalikan ke
  anak, jadi pembungkus yang memudar menyeret kartu ikut pudar — anak tidak pernah bisa
  lebih opaque dari induknya. Scrim putih, tiga panel, dan header karena itu masing-masing
  lapisan yang memudar sendiri, bukan satu `div` pembungkus.
- **Kotak dialog tidak boleh punya latar.** `bg-background` di sana menutupi galeri
  sepanjang transisi, sehingga kartu menyusut di atas layar putih kosong dan galeri muncul
  mendadak. Latarnya pindah ke dalam shell sebagai lapisan yang memudar.

Gutter juga pindah dari kotak dialog ke shell, supaya scrim menutup gutter juga.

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
- **Celah akses selama transisi.** *(Selesai 2026-09-21 — lihat "Penghapusan
  /auto-schedule".)* `/auto-schedule` tetap tunduk pada Akses Halaman (ADR-0011)
  sedangkan tab di `/content` tidak; kunci `/auto-schedule` yang sudah ada dipakai untuk
  menggerbangi tab itu sampai halaman lamanya dihapus.

## Penghapusan /auto-schedule (2026-09-21)

Jaring pengamannya dilepas. Yang dihapus, dan yang sengaja tetap hidup:

**Dihapus.** Halaman `app/(app)/auto-schedule/` beserta lima komponen yang hanya dipakai
di sana (`auto-schedule-panel`, `-detail`, `-content-card`, `-summary`,
`media-preview-carousel`), dan dua route API yang kehilangan pemanggilnya —
`GET /api/auto-schedule` dan `PATCH /api/auto-schedule/[id]`. Rantai kode matinya ikut
dibersihkan: `lib/queue-grouping.ts` (dengan tipe `GroupableRow`/`GroupableContent` pindah
ke `lib/workspace-rows.ts`), `listContentsByIds` dan `findBacklogContents` di
`lib/queue-build.ts`, serta tipe `QueueRowView`/`QueueContentGroupView`/`STATUS_*` di
`components/auto-schedule-types.ts`. `listContentsByIds` adalah near-duplicate dari
`listAllLibraryContents` — dua pembaca library yang bisa berbeda diam-diam.

**Tetap hidup, sengaja.** `lib/auto-schedule.ts` (aturan murni antrean),
`lib/api-auto-schedule.ts` (penulis tabel antrean), komponen yang dipakai ulang Workspace
(`AutoScheduleDraftFields`, `AutoSchedulePlatformRows`, `AutoScheduleManualDialog`),
`auto-schedule-types.ts` (sisa tipe yang dipakai), dan route `approve` / `auto-post` /
`publications` / `report-manual` / `refresh`. **`POST /api/auto-schedule/refresh`
dipertahankan** sesuai ADR-0023: ia jaring manual (mis. setelah Akun baru ditambahkan),
bukan bagian alur halaman.

**Gate tab pensiun, bukan dipindahkan.** Rancangan awal memakai kunci halaman
`/auto-schedule` untuk menggerbangi tab itu. Kunci itu **tidak** dipindahkan ke registry:
registry yang merender navigasi sidebar (ADR-0011), jadi mempertahankannya akan
menghasilkan link ke route yang sudah tidak ada. Tab Auto Schedule kini bagian dari
`/content` dan tunduk pada kunci `/content`. Konsekuensinya diterima: anggota yang dulu
sengaja tidak diberi `/auto-schedule` tetapi punya `/content` kini melihat tab itu.
Kunci `/auto-schedule` dihapus dari `lib/pages.ts`, dan anggota yang `allowedPages`-nya
**hanya** berisi kunci itu akan kehilangan akses `/content` — perlu diperiksa di produksi
sebelum deploy.

**Backlog TikTok pindah ke kartu.** Halaman lama punya kartu "N Content belum punya
unggahan TikTok" dengan tombol Isi Link TikTok. Di Workspace, Content yang masih berutang
Unggahan TikTok membawa mark **"Isi TikTok"** di sudut kiri atas kartunya, yang membuka
dialog yang sama (`TiktokBackfillDialog`, dulu `AutoScheduleBacklogDialog`). Aturannya
diekstrak jadi `needsTiktokBackfill` (`lib/queue-build.ts`) supaya mark dan daftar tidak
bisa berbeda, dan `WorkspaceRow.backlog` membawanya.

**Mark itu SAUDARA tombol baris, bukan anaknya.** Percobaan pertama menaruhnya di slot
`badge` kartu — yang berada DI DALAM tombol baris. Terukur di peramban: klik mark membuka
Workspace di bawahnya sekaligus menutup dialog yang baru dibuka, karena satu klik menjadi
dua aksi. Mark kini diposisikan absolut di atas kartu, di luar tombol baris.

