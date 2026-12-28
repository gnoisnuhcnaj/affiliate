# Affiliate LivouGroup

Konteks domain operasional affiliate: library Content dan Produk, publikasi lintas platform, kiriman serta review Creator Space, dan kampanye komentar Threads oleh agent. Glosarium ini adalah sumber kebenaran istilah — gunakan istilah ini di issue, commit, dan percakapan; hindari sinonim yang terdaftar.

## Language

### Produk & Content

**Produk**:
Produk brand yang terdaftar di registry, memegang Link Produk Langsung (Shopee wajib, TikTok opsional) dan maksimal satu Link Affiliate aktif per platform.
_Avoid_: item, barang

**Content**:
Satu item library di halaman Content: `single_photo` berisi satu foto, `reel` satu video, atau `carousel` beberapa media berurutan yang boleh campur foto dan video. Cover adalah media pertama. Jenis diturunkan otomatis dari media, bukan dipilih operator. Setiap Content menampilkan minimal satu Produk dalam daftar berurutan; posisi pertama adalah Produk Utama. `single_photo` dan `carousel` bisa menjadi bahan Task agent; `reel` belum didukung untuk komentar agent (ADR-0008/0012/0013).
_Avoid_: image, gambar, asset, foto

**ID Content**:
Identitas satu Content dengan format `NNN-S/C/R`: nomor urut global diikuti huruf jenis (S = single_photo, C = carousel, R = reel). Huruf mengikuti jenis media, bukan pilihan operator. Nomor yang telah direservasi tidak dipakai ulang dan boleh memiliki jeda bila registrasi gagal; identitas tidak bisa diedit. Berbeda dari Kode Konten kiriman Creator.
_Avoid_: kode konten, prefix ID (ambigu dengan huruf jenis)

**Tag**:
Label terdaftar berwarna untuk mengelompokkan dan mencari Content. Registry dapat dibaca pengguna dengan akses View halaman Content; pengelolaan nama, warna dan arsip memerlukan Manage halaman Content. Hak halaman adalah acuan otorisasi, bukan sebutan role legacy. Register/edit Content hanya memilih Tag aktif yang telah terdaftar, bukan membuat Tag lewat field. Satu Content dapat memiliki beberapa Tag berurutan. Rename/warna berlaku pada Tag yang sama di semua Content dan Unggahan. Arsip melarang relasi baru tetapi mempertahankan relasi lama sampai dilepas. Nama yang hanya berbeda kapitalisasi atau spasi berlebih dianggap sama.
_Avoid_: kategori, label (terlalu generik), koleksi (fitur itu sudah dihapus, ADR-0007)

**Metode Creation**:
Cara sebuah Content dihasilkan: **AI Generate**, **Re-edit Asset**, atau **Self Shoot**. Berbeda dari jenis Content yang mengikuti format medianya. Dipilih operator saat registrasi; Content lama yang asal pembuatannya belum diketahui ditampilkan sebagai "Belum diisi", bukan diberi metode hasil tebakan.
_Avoid_: jenis (itu format media), metode post (itu `auto`/`manual` pada Unggahan), sumber

**Creator**:
Orang pembuat Content yang dipilih dari Team, baik Staff human aktif maupun Freelance aktif. Creator adalah peran atribusi, bukan registry orang terpisah: admin mengelola orangnya di /team. Identitas atribusi internal tetap memakai ID Creator stabil agar Content lama tidak putus. Creator legacy yang belum terhubung tetap terbaca pada Content lama, tetapi tidak tersedia untuk penugasan baru. Alur penghubungan Creator lama dihentikan setelah fresh start (ADR-0052); identitas Creator baru berasal langsung dari Staff/Freelance tanpa pencocokan nama otomatis. Berbeda dari PIC Register dan hak login; Freelance tidak otomatis memperoleh akses dashboard/PIC. Arsip melarang penugasan baru tanpa menghapus atribusi lama. Nama Staff mengikuti Team live dan nama Creator non-Staff dikelola di tab Creator pada Team; Freelance adalah status kerja, bukan nama tab. Satu Creator wajib dipilih untuk Content baru; Content lama yang belum diketahui tetap kosong.
_Avoid_: PIC (penanggung jawab/register), Akun (registry platform), Metode Creation (cara pembuatan)

**Judul**:
Nama tampilan opsional satu item Content (legacy — tidak lagi wajib dan sudah tidak ada di form). Label tampilan memakai Judul bila ada, lalu fallback "brand · product" dari Produk Utama, terakhir ID Content.
_Avoid_: nama konten (ambigu), title

**Produk Utama**:
Produk pada posisi pertama daftar produk sebuah Content (baris position 1 di `content_products`). Menyumbang fallback label "brand · product", badge brand di tampilan daftar, serta `{link}` dan link top-level payload Task (lihat ADR-0008).
_Avoid_: produk andalan, main product, produk pertama (ambigu dengan urutan slide)

**Foto Produk Tambahan**:
Foto setelah cover milik satu Produk di Brand Product, berbeda dari media Content library. Foto dapat ditambahkan saat registrasi maupun edit; antrean foto dapat diurutkan dan dihapus saat edit, dengan minimal satu foto sebagai cover. Perubahan antrean baru diterapkan saat Simpan; Batal mengembalikan antrean tersimpan. Menghapus foto tersimpan juga menghapus objek medianya, bukan menghapus Content library yang terpisah. Lihat ADR-0004 untuk asal pemisahan ini.
_Avoid_: foto varian produk (bentrok dengan varian carousel), foto gallery

**Link Produk Langsung**:
URL katalog produk tanpa tracking afiliasi, langsung ke halaman produk di Shopee/TikTok. Fallback komentar saat Link Affiliate platform itu tidak ada; juga referensi tim. Shopee wajib saat register, TikTok opsional. Di layar ditulis "Link produk Shopee" / "Link produk TikTok".
_Avoid_: link organik, clean link, URL produk (ambigu)

**Link Affiliate**:
URL afiliasi terlacak yang tertanam di komentar, dimiliki satu Akun Affiliate. Terdaftar per produk per platform; maksimal satu aktif per platform per produk. Diganti langsung saat link lama tidak aktif lagi — tanpa riwayat link lama. Di layar memakai awalan "Affiliate - Link" untuk membedakannya dari Link Produk Langsung (ADR-0017). Form dan tabel Brand Product saat ini hanya menampilkan affiliate Shopee; penghilangan affiliate TikTok dari UI tidak menghapus data atau kontrak platform historis.
_Avoid_: link, URL produk

**Akun**:
Satu login milik tim di platform mana pun, tercatat di registry terpadu halaman /accounts: platform, username, email, password (terenkripsi), persona, PIC (lihat ADR-0009). Peran lama bukan lagi entitas berbeda — hanya cara pemakaian: dailyLimit terisi berarti dipakai agent berkomentar, jadi penanda peran tinggal kolom operasional.
_Avoid_: user, profil, credential

**Akun Affiliate**:
Peran sebuah Akun sebagai pemilik Link Affiliate — registrasi seseorang pada satu program afiliasi (Shopee ATAU TikTok) yang menerima komisi. Sekarang hanya sudut pandang di atas registry Akun, bukan tabel terpisah. Di layar ditulis "Affiliate - Akun Shopee" / "Affiliate - Akun TikTok" — bukan sekadar "Akun Shopee", yang terbaca sebagai login (lihat ADR-0017).
_Avoid_: akun shopee/tiktok (ambigu dengan login), kreator

**Akun Threads**:
Peran sebuah Akun yang dipakai agent berkomentar dengan batas harian (`dailyLimit` terisi).
_Avoid_: akun agent

**Tipe**:
Pembeda pengoperasian sebuah Akun: `agent` (dijalankan Hermes) atau `human` (dioperasikan orang). Default `human`; dipilih saat Edit, bukan saat daftar. Berbeda dari peran Akun Threads — dailyLimit menentukan pemakaian berkomentar, Tipe hanya klasifikasi kepemilikan (lihat ADR-0009).
_Avoid_: staff (nilai lama), Ditangani

**Link Efektif**:
Link yang benar-benar dipakai saat diposting, di-resolve LIVE dari kondisi produk terbaru saat task diambil: Link Affiliate platform itu bila ada, kalau tidak Link Produk Langsung. Di-resolve per produk unggulan konten; `{link}` dan link top-level payload memakai Produk Utama Content yang jadi bahan Task (lihat ADR-0008). Perubahan link produk otomatis berlaku ke semua konten yang menampilkannya.
_Avoid_: link aktif, current link

### Distribusi

**Template Caption**:
Teks caption global yang dikelola dari halaman Content, dengan placeholder `{produk}` dan `{link}` yang tersubstitusi saat Task diambil agent: `{produk}` = daftar nama produk Content dipisah koma, `{link}` = Link Efektif Produk Utama.
_Avoid_: template teks, caption per album

**Task**:
Perintah menuliskan satu komentar berisi satu Content (`single_photo` atau `carousel`) ke satu postingan viral dengan satu akun. Foto yang dikirim: `single_photo` = satu foto; `carousel` = cover + slide 2..N. Caption di-render dari Template Caption (lihat ADR-0012).
_Avoid_: job, pekerjaan

**Blocker**:
Halangan nyata yang membuat agent tidak bisa mengirim komentar (mis. challenge/CAPTCHA, rate limit, sesi login habis). Agent melaporkan task gagal hanya bila ada blocker, disertai alasan tertulis jelas dan screenshot kondisi blocker saat terjadi.
_Avoid_: error (ambigu), post not found

**Failure Screenshot**:
Screenshot kondisi blocker yang di-upload agent saat melaporkan task gagal; bukti visual untuk evaluasi & bahan training perilaku agent.
_Avoid_: bukti error

**Posting**:
Catatan satu komentar yang berhasil disebarkan agent (permalink komentar, caption yang dipakai, waktu).
_Avoid_: post (ambigu dengan postingan target)

**Auto Comment**:
Riwayat komentar yang disebarkan agent, dengan tampilan Tabel sebagai default serta Kanban per akun; catatan task gagal dan blocker dibedakan dari komentar yang berhasil. Halaman `/auto-comment` (dulu "Posting Tracker" di `/tracker`, diganti 2026-08-31).

### Publikasi Organik

**Halaman Content**:
Halaman `/content` — galeri tunggal berisi seluruh item **Content** (single_photo/carousel/reel, lihat ADR-0007). Tidak ada registrasi terpisah; tambah aset lewat "+ New Content" (satu antrean media untuk foto dan/atau video, Creator, Metode Creation, PIC Register, daftar Produk, dan Tag opsional; jenis Content mengikuti media).
_Avoid_: library content (tab lama), materi, aset, postingan

**Workspace**:
Tiga panel yang menggantikan halaman `/auto-schedule`: **kiri** daftar seluruh library beserta status tiap platform, **tengah** satu Content yang sedang dilihat, **kanan** rinciannya beserta aksinya. Dibuka dengan menekan thumbnail di galeri, dan ditutup kembali ke galeri. Lebar panelnya tetap, tidak bisa digeser (ADR-0028). Status tiap platform tampil sebagai chip pada kartu panel kiri (`Terunggah` / `Menunggu` / `Dikirim` / `Gagal` / `Tidak ada akun`) — bukan tombol aksi. Mencatat Unggahan TikTok hanya dari baris TikTok di panel kanan (**Post → Manual**); mark "Isi TikTok" yang dulu membuka dialog itu langsung dari kartu sudah dihapus (2026-09-26).
_Avoid_: three-pane, split view, editor

**Preview Morph**:
Pratinjau besar satu Content yang terbuka saat kartu di halaman Content di-klik (morph dari kartu kecil menjadi panel besar). Isinya kartu 9:16 beserta strip slide di kirinya; **tidak ada aksi di sini** — setiap aksi tingkat Content pindah ke panel kanan, dan strip slide adalah satu-satunya navigasi di dalam satu Content (berpindah Content dilakukan dari daftar, bukan dari carousel).
_Avoid_: modal, dialog, lightbox, preview pane

**Unggahan**:
Satu publikasi satu Content ke satu platform oleh satu Akun (peran publikasi organik; beberapa label UI masih menyebutnya "Akun Sosmed", bukan entitas akun terpisah), dengan link unggahan, riwayat metriknya, dan minimal satu Produk yang dipasarkan. Aturan brand: unggahan ke TikTok hanya boleh memasarkan produk dari satu brand; platform lain bebas mencampur brand. Metrik terdiri dari engagement publik (hasil scraping) dan metrik commerce (sales, klik etalase — dari dashboard platform). Setiap Unggahan mencatat **metode post** (`auto` = Automate Tools cloud atau `providerId = 'mobile-mcp'` dengan badge nama **HP Kantor** di `/uploaded`, `manual` = staf) dan, bila punya Komentar Sendiri, **teks komentar yang benar-benar tayang** — bukan draft, yang boleh diedit setelah publikasi.

Penamaan canonical permukaan dashboard memakai halaman `/uploaded`, API `/api/uploaded/*`, komponen `UploadedPanel` / `UploadedFormDialog`, dan modul `lib/api-uploaded.ts` (ADR-0082). Endpoint `/api/unggahan/*`, endpoint agent `/api/agent/unggahan-metrics/*`, serta tabel fisik PostgreSQL (`unggahans`, `unggahan_products`, `unggahan_cart_products`, `unggahan_metrics`) tetap dipertahankan sebagai lapisan kompatibilitas tanpa migrasi destruktif.

**Satu Content × satu platform = satu Unggahan** (2026-09-30). Tidak ada duplikasi: Content yang sama tidak boleh punya dua unggahan di platform yang sama, berapa pun Akun atau link-nya. Unggahan kedua yang muncul berarti **koreksi** baris pertama — ia memperbaiki catatan yang sama, bukan menambah riwayat. Diterapkan di `POST /api/uploaded` (dan shim `POST /api/unggahan`) serta `backfillTiktokPublication`, yang menolak baris kedua untuk content × platform yang sama.
_Avoid_: post, Posting (itu komentar agent), share, konten

**Quick Report**:
*Dihapus 2026-09-29 (ADR-0033).* Aksi melaporkan Unggahan TikTok yang sudah tayang, langsung dari halaman Content. Dihapus karena jadi permukaan kedua untuk mencatat hal yang sama dengan Post → Manual di panel Platform — dua cara berbeda untuk satu tindakan, dan yang kedua tidak punya tempat centang keranjang. Perekamannya sekarang satu jalur: panel Platform (`/content` → pilih Content → Auto Schedule → baris TikTok → Post → Manual).

**Auto Schedule**:
Alur menyiapkan dan mencatat publikasi satu Content ke platform-platform yang memiliki Akun sesuai Akun Kontennya. Postingan Utama dapat dijadwalkan melalui Automate Tools bila platform mendukungnya, atau dicatat melalui Lapor Manual. Unggahan TikTok bukan prasyarat untuk platform lain. Auto Post membuka Kalender Akun Tujuan untuk memilih tanggal dan jam WIB; bukan perintah terbit langsung.
_Avoid_: Auto Posting (nama kerja awal), cross-post (istilah teknis)

**Kalender Akun Tujuan**:
Kalender jadwal Content untuk satu Akun pada satu platform. Menampilkan jadwal yang dibuat melalui aplikasi, bukan gabungan semua Akun dan bukan seluruh jadwal yang dibuat langsung di Automate Tools. Nama yang sama di Threads dan Facebook tetap dua kalender berbeda. Tanggal dan jam memakai WIB. Terjadwal belum berarti Terbit: jadwal baru menghasilkan Unggahan setelah publikasi terkonfirmasi.
_Avoid_: kalender semua akun, Unggahan (jadwal belum tayang)

**Platform Sumber**:
Platform asal sebuah Content — **TikTok**, dan tidak pernah jadi platform tujuan. Unggahan TikTok dicatat **setelah** Content dibuat, dari baris TikTok di panel Workspace — form upload tidak lagi menanyakannya (ADR-0032).
_Avoid_: platform asal (ambigu dengan Akun Affiliate), source (istilah kode)

**Akun Konten**:
Satu **username** yang dipakai sebuah Content untuk **semua** platformnya. Dipilih sekali di panel Workspace, di atas Caption; setiap platform lalu menjawab dua hal: apakah ada Akun dengan nama itu di sana (`Waiting`), atau belum ada (`No Account`).

Bentuknya nama, bukan Akun: registry di-kunci dengan (platform, username), jadi satu nama bisa sah menjadi empat baris — TikTok, Shopee, Threads, Facebook — dan tiap platform dijawab terpisah. Aturan lama menyebut Akun TikTok sebagai identitas dan menuntut username platform lain **sama persis**; itu tidak pernah berlaku karena platform berbeda kebiasaan soal `@`, sehingga `@livougroup` dan `livougroup` terbaca sebagai dua akun berbeda. Sekarang keduanya identity yang sama (2026-09-26).

**TikTok bukan syarat dalam alur Workspace.** Platform-platform mengikuti Akun Konten yang dipilih; yang belum memiliki Akun dengan nama itu ditandai `No Account`.
_Avoid_: akun utama, identitas konten, satu akun

**Materi Publikasi Bersama**:
Satu caption dan satu teks komentar yang disiapkan untuk seluruh platform tujuan dari satu Content. Caption tidak diberi link affiliate otomatis; komentar memuat daftar nama produk dan Link Affiliate semua produk sesuai urutannya yang tidak dapat dihapus. Materi beserta daftar link dikunci ketika publikasi pertama dimulai atau hasil manual pertama dicatat, supaya platform berikutnya menggunakan versi yang sama. Istilah disepakati 2026-09-10 untuk pengembangan panel Auto Schedule.
Penyuntingannya dijaga **revisi**: simpan yang membawa revisi usang ditolak, dan draft yang belum tersimpan tidak pernah dibuang diam-diam — operator diberi peringatan menetap untuk memilih antara melihat versi terbaru atau menimpanya (ADR-0027).
_Avoid_: caption per platform, template global (itu aturan pembentukan teks, bukan materi satu Content)

**Komentar Sendiri**:
Komentar atau balasan pada Postingan Utama milik Akun yang sama, berisi teks tambahan dan Link Affiliate produk; bukan komentar Hermes pada postingan orang lain. Pada jalur Mobile MCP (HP terhubung), Facebook mengotomatiskan pengiriman Komentar Sendiri tepat setelah Postingan Utama terbit (atau dijadwalkan/di-retry terpisah lewat tahap `comment` / job `mobile_comment` tanpa mengulang Postingan Utama, ADR-0085); Instagram hanya memakai caption, tanpa komentar link (ADR-0094); pada jalur cloud tanpa HP, Facebook tetap memakai tahap terpisah yang dicatat manual. Threads memakai satu langkah publikasi: pada Auto melalui Buffer, Postingan Utama dan balasan disiapkan serta dikirim bersama sebagai thread baru. Ini bukan kemampuan menambahkan balasan otomatis ke posting lama. Shopee tidak memakainya — produk masuk lewat Keranjang Produk. Histori komentar Threads lama tetap fakta tersendiri; posting lama tanpa balasan tidak dianggap pernah mengirim balasan hanya karena langkahnya kini satu.
_Avoid_: Posting (istilah komentar Hermes), caption, Unggahan kedua

**Postingan Utama**:
Publikasi Content ke platform tujuan yang menghasilkan satu Unggahan. Keberhasilannya tetap tercatat walaupun Komentar Sendiri belum selesai atau gagal.
_Avoid_: komentar, publikasi selesai (belum tentu seluruh tahap selesai)

**Keranjang Produk**:
Daftar produk yang disematkan pada Postingan Utama. **Bukan tahap publikasi** — ia prasyarat milik Postingan Utama, dan tidak pernah muncul sebagai langkah tersendiri di Stepper.

Dua mekanismenya berbeda dan tidak boleh dicampur:

- **Shopee** — prasyarat KERAS. Dalam pencatatan manual, `recordManualStage` menolak Postingan Utama bila `cartConfirmed !== true` (ADR-0026). Atestasinya tinggal di `auto_schedule_stages.cartConfirmed`. Pada unggahan otomatis Mobile MCP, Shopee juga langsung menautkan keranjang pada tahap unggah awal.
- **TikTok** — strategi **organik dulu, keranjang menyusul** (ADR-0080). Unggahan awal TikTok melalui Mobile MCP selalu **tanpa keranjang**, juga pada akun Siap Keranjang (ADR-0094), agar distribusi organik naik lebih dulu. Pemasangan keranjang dilakukan beberapa hari kemudian melalui **Antrean Pasang Keranjang TikTok** (`tiktok_cart_jobs`) atau penandaan manual. Centangnya opsional di mana pun publikasi dicatat, disimpan PER PRODUK di `unggahan_cart_products` (2026-09-29), dan dibaca lewat kolom `Keranjang TikTok` di `/uploaded` — terpisah dari kolom `Product`, yang tetap menjawab "produk apa yang dipasarkan". Badge `Belum Ada Keranjang` di panel Platform `/content` menandakan masih ada produk yang belum masuk keranjang.

`cartConfirmed` di `unggahans.cart_confirmed` TETAP ada: ia bukti "semua" yang dibawa baris yang direkam sebelum tabel per produk lahir (2026-09-23), dan mengabaikannya akan melaporkan pekerjaan selesai sebagai belum.
_Avoid_: Komentar Sendiri, daftar link komentar, tahap keranjang, syarat penyimpanan

**Kesiapan Keranjang TikTok**:
Status review per Akun TikTok di `/accounts` (`accounts.tiktok_cart_status`) yang menentukan apakah akun tersebut sudah memenuhi syarat fitur keranjang affiliate: **Belum Direview** (`unreviewed`, default), **Belum Siap Keranjang** (`not_ready`), atau **Siap Keranjang** (`ready`), dilengkapi catatan dan waktu review (ADR-0080). Hanya unggahan milik akun berstatus **Siap Keranjang** yang boleh dijadwalkan ke **Antrean Pasang Keranjang TikTok**.
_Avoid_: status koneksi Automate Tools, asumsi semua akun TikTok otomatis punya keranjang

**Antrean Pasang Keranjang TikTok**:
Antrean terpisah (`tiktok_cart_jobs`, API `/api/auto-schedule/tiktok-cart`, sheet **Antrean Keranjang TikTok** di `/content` dan `/uploaded`) untuk menjadwalkan pemasangan keranjang produk pada unggahan TikTok organik yang sudah tayang (ADR-0080). Dilengkapi indikator **Matang Organik** (`H+3` atau `≥ 1.000 views`) vs **Dipanasin**, aksi 1-klik **Jadwalkan Batch** (`action: 'batch_schedule'`, ADR-0085), serta **Auto-Sync Views dari HP** saat perangkat idle (`poll_due_metrics_sync`/`complete_metrics_sync`) dan tombol **Sinkronkan Views HP** (`action: 'queue_metrics_sync'`, ADR-0086). Satu job mendukung multi-produk se-brand pada satu video, dieksekusi HP terikat melalui alur edit video TikTok, menghormati **Blok Sesi Akun HP (1 Jam)**, dan memperbarui `unggahan_cart_products` serta `unggahans.cart_confirmed` setelah berhasil.
_Avoid_: menggabungkan pasang keranjang TikTok ke upload awal, melonggarkan aturan keranjang wajib Shopee (ADR-0026)

**Antrean Auto Schedule**:
Satu pekerjaan publikasi satu Content × satu platform tujuan × satu Akun tujuan. Bukan Unggahan: Postingan Utama yang sudah tayang dan diketahui URL-nya menghasilkan Unggahan. Selesainya pekerjaan mencakup seluruh tahap yang berlaku: Postingan Utama dan Komentar Sendiri terpisah untuk Facebook; **satu publikasi root + balasan** untuk Threads Auto melalui Buffer; atau **Postingan Utama saja** untuk Shopee — Keranjang Produk-nya adalah prasyarat, bukan tahap kedua. Pekerjaan dibentuk dari Content dan Akun Konten yang dipilih; tidak perlu menunggu Unggahan TikTok dicatat dan tidak ada tombol penyusunan antrean tersendiri. Semantik dua tahap disepakati 2026-09-10; model Shopee disederhanakan jadi satu tahap pada 2026-09-15 (ADR-0026).
_Avoid_: jadwal, tugas (itu Task milik agent), antrian

**Lapor Manual**:
Mencatat hasil publikasi yang sudah dilakukan staf di platform, bukan menjalankan unggahan atau menjadwalkannya. Dalam alur dua tahap yang disepakati 2026-09-10, Postingan Utama boleh dicatat lebih dahulu dan Komentar Sendiri menyusul, masing-masing dengan URL serta tanggal/jam WIB; tahap otomatis yang gagal juga boleh diselesaikan manual. Shopee meminta hasil Postingan Utama dan konfirmasi Keranjang Produk, tanpa komentar. Koreksi hasil memperbaiki catatan yang sama, bukan menambah publikasi kedua atau membuka kembali Materi Publikasi Bersama yang sudah terkunci.
_Avoid_: unggah manual (itu perbuatannya, bukan catatannya), input unggahan (itu form `/uploaded`)

**Percobaan Gagal**:
Satu catatan append-only bahwa sebuah tahap Antrean Auto Schedule gagal di percobaan ke-N, lengkap dengan kode dan pesan kegagalannya. Berbeda dari `attemptNumber` di baris tahap — yang hanya menyisakan percobaan TERAKHIR, jadi retry yang akhirnya berhasil menghapus jejaknya. Percobaan Gagal yang tidak pernah berhasil tetap terbaca di halaman `/uploaded`.
_Avoid_: retry (itu perbuatannya), status tahap (itu keadaan sekarang, bukan sejarahnya)

**Persona**:
Karakter yang dimainkan sebuah Akun di platform-nya (mis. "ibu rumah tangga 30-an, suka promo") agar gaya posting konsisten antar penanggung jawab.
_Avoid_: karakter fiksi, bio

**PIC**:
Person in Charge — Anggota Tim human aktif yang bertanggung jawab atas Akun atau registrasi Produk/Content. Dipilih dari Team, bukan identitas login tersendiri. Atribusi historis tetap terbaca ketika anggota diarsipkan; PIC Register berbeda dari Creator yang membuat Content.
_Avoid_: owner, admin

**Arsip Akun**:
Cara akun "dihapus": disembunyikan dari tampilan default dengan `archivedAt`, tapi baris + riwayatnya tetap bisa dilihat. Pengganti hard delete untuk kredensial.
_Avoid_: hapus akun, soft delete (istilah teknis)

**Automate Tools**:
Layanan pihak ketiga yang dipakai aplikasi untuk menerbitkan konten ke platform — PostNify dan Buffer untuk Threads/Facebook Pages, serta tool tersendiri untuk TikTok (browser) maupun Shopee (perangkat) di masa depan (ADR-0022). Yang otomatis adalah unggahannya; "tool" adalah alat yang melakukannya. Satu Akun ditautkan ke satu akun miliknya di tool tersebut, dan statusnya dibaca dengan **Status Koneksi Automate Tools**. Kunci API-nya disimpan terenkripsi di aplikasi, jadi bisa diisi dari dialog tanpa akses server — dengan menempel kunci, atau dengan menyambungkan lewat halaman otorisasi tool itu sendiri tanpa perlu terminal (ADR-0035, ADR-0036). Kuncinya tetap milik akun staf di sisi tool; yang berubah hanya cara memperolehnya.
_Avoid_: mesin/Mesin (metafora yang perlu diganti), engine (istilah kode), Auto Schedule (itu antrean, bukan alatnya)

**Status Koneksi Automate Tools**:
Keadaan sambungan sebuah Akun ke Automate Tools — empat, bukan dua, dan seluruhnya ditulis dalam bahasa Inggris karena kolom ini berdiri sendiri. **Connected**: tool mengenali akun dan identitas platformnya cocok. Untuk Facebook Page Buffer, identitas memakai Page ID yang tujuan/link-nya dikonfirmasi operator—bukan menganggap nama Page sebagai username. **Disconnected**: pernah disambung, kini tidak dikenali lagi, biasanya karena token kedaluwarsa. **Wrong Account**: sambungannya hidup dan sehat, tapi menunjuk akun atau platform yang berbeda dari yang tercatat di tabel Akun (ADR-0037). **Not Connected**: belum disambungkan, sudah disambungkan tetapi belum pernah diperiksa, atau toolnya tidak memberi cukup informasi untuk dipastikan. Dua keadaan terakhir sengaja dipisah: menyambungkan bukan memverifikasi, sehingga Akun yang baru saja disambungkan tetap "Not Connected" sampai koneksinya diperiksa — dan muncul sebagai "needs checking". "Not Connected" bukan kegagalan. "Wrong Account" juga gagal, tapi perbaikannya berlawanan dengan "Disconnected": sambungannya tidak putus, jadi yang harus diperbaiki adalah memilih ulang akunnya atau membetulkan username — menyambung ulang tool tidak akan pernah menolong. "Not Connected" bukan sinonim "Disconnected": yang pertama belum pernah ada, yang kedua pernah ada lalu putus.
_Avoid_: status postnify (nama vendor), koneksi aktif, terautentikasi (menyiratkan verifikasi yang belum tentu terjadi)

**Organisasi Buffer**:
Ruang kerja Buffer yang menaungi channel-channel tim. Dipilih admin secara eksplisit saat menyambungkan personal API key; kunci tidak otomatis dibatasi pada organisasi itu oleh Buffer. Aplikasi memakai hanya organisasi yang dipilih untuk publikasi. Mengganti organisasi tidak boleh memindahkan pekerjaan yang sudah dikirim ke tujuan baru.
_Avoid_: akun utama (ambigu dengan Akun Konten), channel (itu akun platform di dalam organisasi)

**Koneksi Buffer**:
Satu sambungan aplikasi ke satu organisasi Buffer milik satu pemilik akun Buffer. Beberapa koneksi dapat disimpan sekaligus; labelnya mengikuti nama organisasi. Akun sosial memilih koneksi dan channel secara eksplisit. Mengarsipkan koneksi menghentikan publikasi baru, bukan menghapus akses histori. Nama organisasi bukan identitas unik dan bukan quota yang dapat digabung.
_Avoid_: akun sosial (itu Akun platform), provider (Buffer tetap satu provider)

**Tujuan Publikasi**:
Automate Tools, koneksi dan organisasi bila berlaku, dan channel yang dipakai pada satu percobaan publikasi. Tujuan ditetapkan sebelum pengiriman dan tetap dipakai untuk membaca hasilnya; mengganti tautan Akun kemudian tidak mengubah pekerjaan yang sudah berjalan.
_Avoid_: akun sekarang (bisa berubah sesudah pengiriman), ID post saja (tidak unik lintas tool)

**Riwayat Akun**:
Catatan setiap perubahan nilai field sebuah Akun: nilai lama → baru + waktu, termasuk nilai password lama (terenkripsi). Belum mencatat siapa pengubahnya (auth per-user kini memungkinkan — menyusul bila perlu, lihat ADR-0010).
_Avoid_: audit log (itu activity log), changelog

**Buka Password**:
Aksi menampilkan password terenkripsi sebuah Akun. Wajib lewat dialog konfirmasi: pengetik nama sendiri sebagai pernyataan sadar; nama itu dicatat ke activity log.
_Avoid_: reveal (di UI), lihat password (tanpa jejak)

**Slot Akun Perangkat & Kartu Kesehatan HP**:
Pemetaan akun ke HP Android fisik mendukung dua lapis yang saling selaras: slot spesifik per platform (`device_platform_account_slots` + `device_platform_states`, maksimal 2 akun per platform per HP, ADR-0087) serta kompatibilitas mundur slot identitas lintas platform (`workspace_device_account_slots`, ADR-0075). Halaman `/accounts → Koneksi perangkat` menampilkan **Grid Card per HP** yang ringkas di luar (status keseluruhan `Aman · Terhubung` / `Perlu Cek` / `Terputus`, 4 baris logo platform & akun terhubung, waktu cek terakhir) dengan **Drawer Detail Teknis** di dalamnya (telemetri baterai/storage/layar, penautan Slot 1–2 per platform, saran tautkan 1-klik, dan tombol **Cek & Deteksi Akun**). Kesehatan sesi disinkronkan secara hibrida tanpa biaya AI: heartbeat USB 15 detik, cek harian 24 jam + cek manual saat HP idle (`poll_due_account_checks` / `complete_account_check` dengan auto-link unik), serta refresh pasif pasca-eksekusi upload/keranjang/komentar; hasilnya tampil dua arah di kolom **Perangkat HP** pada tabel Account, menjadi **Pre-Flight Gate** pemblokir dini pada `/content`, Planner Mingguan, dan Keranjang TikTok saat sesi terkonfirmasi `Sesi Logout`/`App Kosong`/`Salah Akun`, serta tampil pada kartu **HP Kantor** di Overview (`/`).
_Avoid_: mengasumsikan sesi aplikasi sehat ketika sudah terdeteksi logout/app kosong/salah akun, memblokir penjadwalan untuk slot baru berstatus `Belum Dicek`

**Performa & "biasanya"**:
Tampilan kedua di Uploaded: satu baris per Content, satu kolom per platform. **Biasanya** adalah nilai tengah postingan lain dari akun dan platform yang sama di umur yang sama (hari ke-1, 3, 7, atau 30); tanda ↑ dan ↓ hanya untuk yang jauh dari biasanya (ADR-0099).
_Avoid_: membandingkan views postingan beda umur, rata-rata (yang dipakai median)

**Siapkan HP**:
Panduan enam langkah dari PC kosong sampai HP siap dipakai (ADR-0100). Setiap langkah dicek dari laporan PC dan HP, bukan dicentang user. **Uji gerak** berarti PC benar-benar membuka aplikasi di HP dan membaca layarnya.
_Avoid_: pairing, ADB, Mobile MCP (istilah teknis, tidak untuk user), onboarding (itu undangan anggota tim)

**Alur HP**:
Urutan langkah yang diajarkan agent di satu HP untuk satu platform, disimpan sebagai versi, lalu dijalankan Connector sendiri tanpa agent (ADR-0097). Jenisnya **Upload Konten** untuk keempat platform HP (ADR-0098) dan **Baca Performa** untuk Shopee. Versi baru harus lolos **Uji** di HP yang sama dan diaktifkan manusia lewat *Pakai versi ini*; hanya satu versi yang dipakai per HP dan platform.
Alur Upload berhenti di depan tombol Posting; yang menekannya selalu Connector, dan bila alurnya tidak cocok upload dilanjutkan dengan **langkah bawaan**.
_Avoid_: script HP (agent tidak mengirim kode), langkah bawaan (itu kode upload di Connector), selector (itu kamus tombol ADR-0089)

**Kalibrasi Alur**:
Sesi belajar satu Alur HP: agent mencoba langkah, melaporkan hasilnya satu per satu ke website, lalu menyimpan versi. **Kalibrasi ulang** dimulai dari **langkah yang rusak**, yaitu langkah tempat alur berhenti karena layar aplikasi berubah.
Untuk upload, **video contoh** dari satu Content disalin ke HP dulu dan tidak pernah diterbitkan.
_Avoid_: menyebut alur rusak saat HP terkunci atau logout (itu masalah HP, bukan alur)

**Penjadwalan Mobile MCP, Blok Sesi Akun (1 Jam), & Jam Sibuk HP**:
Penjadwalan unggahan TikTok, Instagram, Facebook, dan Shopee melalui HP fisik yang terikat pada **Slot Akun Perangkat** (ADR-0076, diperbarui ADR-0081). Status live HP (`Terhubung` bila `state = 'device'` dalam 45 detik terakhir, `Offline`, atau `Tidak diizinkan`) tampil di Workspace `/content` dan dialog jadwal. Penjadwalan waktu WIB masa depan tetap diizinkan saat HP offline dan disimpan durabel di `auto_schedule_stages` (`providerId = 'mobile-mcp'`). Untuk mengakomodasi pergantian profil aplikasi di satu HP fisik tanpa tabrakan, server dan kalender menerapkan dua aturan jarak pada `deviceId` yang sama:
- **Antar Akun Berbeda (Slot 1 ↔ Slot 2)**: mengunci **Blok Sesi Akun 1 Jam** (`[T, T + 60 menit)`) — akun lain pada HP yang sama tidak dapat dijadwalkan di dalam rentang 60 menit tersebut.
- **Akun yang Sama Lintas Platform**: jeda minimal **15 menit** antar platform (`+00`, `+15`, `+30`, `+45` menit lewat tombol 1-klik **Jadwalkan Semua Platform** `/api/auto-schedule/schedule-all`) agar satu akun dapat menuntaskan seluruh platformnya dalam satu blok 1 jam. HP berbeda tetap berjalan paralel.
_Avoid_: antrean Buffer/PostNify (itu jalur API cloud terpisah), bentrok lintas HP berbeda, menyisipkan akun Slot 2 di tengah blok 1 jam Slot 1

**Missed-Window Guard & Smart Reschedule**:
Penjaga anti-serobot pada runner Mobile MCP (ADR-0081). Jika HP baru online kembali setelah jadwal terlewat lebih dari 45 menit atau menabrak blok sesi akun lain yang sedang berjalan, server menandai job gagal dengan kode `MISSED_SCHEDULE_WINDOW` alih-alih menyerobot slot jam berjalan. Operator dapat menekan **Smart Reschedule** (`/api/auto-schedule/smart-reschedule`) untuk memindahkan job gagal/terlewat ke slot 1 jam kosong terdekat pada HP yang sama secara otomatis.
_Avoid_: memaksa eksekusi jadwal basi berjam-jam kemudian di tengah jadwal akun lain

**Staging Media Perangkat (`LivouUpload`)**:
Alur transfer foto/video Content dari Cloudflare R2 ke HP Android untuk eksekusi unggahan Mobile MCP (ADR-0077). Windows Connector mengunduh stream media lewat `GET /api/internal-mobile-upload/media` berautentikasi `Bearer wbridge_...` ke folder temp privat lokal, mendorongnya lewat `adb push` ke `/sdcard/DCIM/LivouUpload/<jobId>/` dengan nama urut `01_item.<ext>`, menyamakan mtime (`touch`) serta memverifikasi ukuran (`stat -c %s`), memicu MediaStore scan agar langsung tampil di galeri HP, lalu menghapus berkas lokal, folder HP, dan entri MediaStore setelah unggahan selesai atau gagal. Konektor juga membersihkan folder yatim di `/sdcard/DCIM/LivouUpload` saat startup agar memori HP tidak penuh (ADR-0081).
_Avoid_: mengunduh URL publik `*.r2.dev` langsung di HP, meninggalkan berkas media permanen di `/sdcard/DCIM`

**Runner Multi-HP Paralel (Serial per HP) & Otonomi Farm HP**:
Scheduler dan eksekutor unggahan terjadwal Mobile MCP tanpa browser terbuka melalui `POST /api/internal-mobile-upload/jobs` dan Windows Connector (ADR-0078, diperkuat ADR-0081 dan ADR-0084). Pada build internal kantor, Windows Connector berjalan **Plug-and-Play otomatis** begitu PC menyala dan kabel USB HP tercolok: status heartbeat, remote `livou-mobile` Kontrol Agent (`/api/internal-native`), dan scheduler Multi-HP Auto Upload aktif **bersamaan** di atas satu transport `NativeMobileMcp` terserialisasi (`createSharedNativeMcp`) tanpa klik tray maupun pop-up konfirmasi, sambil tetap fail-closed pada `native-host.lock` dan integritas SHA-256 `adb.exe` serta mempertahankan build customer 100% status-only (ADR-0084). Satu PC Windows mengeksekusi 2–5+ HP Android online secara paralel lintas HP sambil mengunci maksimal satu job aktif per HP lewat `workspace_devices.active_job_id`, `fence` monoton, dan lease 180 detik (`+30 detik` grace recovery). Kemampuan otonomi konektor meliputi **Auto-Switch Profile** (Slot 1 ↔ Slot 2 pada TikTok/IG/FB/Shopee), **Auto-Wake** (`KEYCODE_WAKEUP` + swipe lockscreen + deteksi pre-flight PIN terkunci atau ruang kosong `< 200 MB`), **Pop-up Guard** & reset `HOME` pasca-job, jeda manusiawi + micro-jitter koordinat, tangkapan permalink nyata via *Bagikan → Salin tautan* + clipboard Android, **Multi-HP USB Pairing** tanpa mencabut kabel HP lain, `powerSaveBlocker` anti-sleep Windows, serta **Telemetri Kesehatan HP** (baterai %, sisa penyimpanan GB/MB, status kunci layar) pada `/accounts → Koneksi perangkat`. Kegagalan sebelum tombol terbitkan ditekan dicatat `failed` (aman dijadwalkan ulang), sedangkan error/timeout sesudahnya dicatat `unknown` (**Perlu Cek HP**, tidak auto-retry). Unggahan berhasil langsung membuat/memperbarui baris **Unggahan** (`method = 'auto'`, `providerId = 'mobile-mcp'`, `mobileDeviceId`) dan membersihkan berkas staging `LivouUpload`.
_Avoid_: auto-retry setelah tombol terbitkan tersentuh, menjalankan dua job sekaligus pada satu HP fisik, mencabut kabel USB HP lain saat pairing

**Notifikasi Gagal, Kontrol Jadwal, & Resolusi `Perlu Cek HP`**:
Peringatan kegagalan dan kendali operasional unggahan HP langsung di dashboard tanpa webhook eksternal (ADR-0079, ADR-0082). Saat eksekusi Mobile MCP berakhir `failed` atau `unknown`, Windows Connector mengambil **Failure Screenshot** layar HP terakhir (PNG/JPEG/WebP ≤ 5 MB) dan mengirimkannya lewat `complete_job` untuk disimpan di object storage (`agent/screenshots/<id>.<ext>`) serta dirujuk pada `auto_schedule_stages.submission_snapshot.lastFailureScreenshotKey`. Dashboard menyediakan:
- Badge hitungan **Gagal Upload**, filter **Gagal / Perlu cek**, toast real-time lewat `GET /api/auto-schedule/failure-alerts`, dan dialog detail error dengan pratinjau screenshot layar HP via `/photos/[...key]`.
- Aksi **Ubah Jadwal** dan **Batalkan Jadwal** (`/api/auto-schedule/cancel-schedule`) untuk job Mobile MCP yang belum diklaim HP, tombol **Isi dari Template** di Workspace Caption, serta drawer **Jadwal & Riwayat HP** (`/api/auto-schedule/mobile-timeline`) di `/content`.
- Resolusi 1-klik untuk status **Perlu Cek HP (`unknown`)** (`/api/auto-schedule/resolve-unknown`) baik untuk upload maupun keranjang TikTok: operator memilih **Sudah Tayang — Simpan Link** (menutup stage dan mencatat Unggahan/keranjang) atau **Belum Tayang — Reset Jadwal** (mengembalikan ke `Menunggu` agar bisa dijadwalkan ulang).
- Ringkasan kesehatan farm **HP Kantor (Mobile MCP)** (HP online, antrean hari ini, alert gagal/perlu cek) serta hitungan **Siap dijadwalkan** pada kartu **Keranjang TikTok** di halaman `Overview` (`/`).
_Avoid_: membanjiri toast lama setiap reload halaman, menampilkan tombol jadwalkan ulang untuk status `unknown` sebelum HP diperiksa, mengabaikan isu publikasi TikTok/Instagram di Overview

**Planner Mingguan Multi-HP**:
Dialog matriks visual **Jam (`08:00–21:00` WIB) × HP** untuk 7 hari ke depan beserta **Auto-Fill Seminggu** di `/content` (`/api/auto-schedule/weekly-planner`, ADR-0083). Menampilkan peta blok sesi 1 jam **Slot 1** vs **Slot 2** pada setiap HP secara berdampingan dan memungkinkan operator memilih sekumpulan Content siap tayang, mensimulasikan pembagian slot kosong mingguan (menghormati blok 1 jam antar akun, jeda 15 menit lintas platform, antrean keranjang TikTok, serta batas konten per akun per hari), lalu menerapkannya sekaligus.
_Avoid_: menumpuk dua akun berbeda pada jam yang sama di satu HP, menerapkan batch tanpa simulasi pratinjau

### Hunting

**Hunt**:
Postingan viral kandidat hasil hunting agent, lengkap metrik engagement saat ditemukan.
_Avoid_: kandidat

**Snapshot Target**:
Snapshot isi & engagement postingan target pada momen agent berkomentar. Angka adalah angka saat itu dan sengaja tidak pernah diperbarui sesudahnya.
_Avoid_: live metrics, snapshot post

**Engagement**:
Likes, replies, reposts, quotes pada satu postingan Threads.
_Avoid_: metrik, stats (tanpa konteks)

### Creator Space

**Creator Space**:
Halaman /creator-space untuk kiriman, preview dan diskusi dengan panel/tabel bersama bagi staff dan Creator. Staff dengan akses View Creator Space melihat seluruh kiriman; Edit diperlukan untuk keputusan review dan Manage untuk mencatat Payment. Creator hanya miliknya, Status/Payment read-only dan tanpa aksi import library. Tampilan Tabel dan Kanban berbagi pencarian, filter status, Ready To Pay, PAID, serta Add to Library (Approve yang belum terhubung). Kanban tidak mengubah status melalui drag; keputusan tetap melalui alur review. URL lama /freelance dan /freelance/login tetap redirect. Freelance adalah status kerja, bukan nama fitur.

**Creator dengan login portal**:
Creator berstatus Freelance yang memiliki identitas login portal tersendiri. Onboarding baru melalui undangan Creator dari pengelola berwenang di Team → Creator; penerima menentukan email dan password sendiri, bukan admin membuatkan kredensial lewat Edit profil. Bukan staff berperan viewer/editor; hanya dapat melihat dan mengirim hasil sendiri. Arsip profil/Creator atau perubahan status Creator menghentikan akses portal.

**Kiriman Creator**:
Catatan hasil editing untuk satu Brand terdaftar, dengan Tanggal Submit serta riwayat versi. Format ditentukan otomatis: satu link foto menjadi Single Photo, satu link video menjadi Reel, dua atau lebih link file Drive publik menjadi Carousel dan boleh campuran foto/video. Form dimulai satu link dengan Tambah Media; label format adalah hasil deteksi, bukan pilihan manual. Slide pertama adalah cover; urutan mengikuti field, nama file bebas tanpa syarat 01-. Format pilihan wajib sesuai media sebenarnya. Form baru tidak memakai link folder atau membutuhkan Google API key (ADR-0066); sumber folder historis tetap kompatibel. Kirim menyimpan daftar link dan urutan versi, bukan salinan media. Preview dimuat langsung dari Google Drive; isi file eksternal masih dapat berubah. Download/upload lengkap baru berlangsung pada Add to Library setelah Approve. Add to Library mempertahankan urutan dan campuran media, bukan mengambil satu file saja. Judul/tanggal selesai lama merupakan data historis, bukan field wajib kiriman baru. Bukan Content library atau Unggahan. Status Need Review, Approve, atau Need Revise; revisi mempertahankan versi lama dan mengembalikan status Need Review. Creator dapat mengganti Brand terdaftar dan link melalui menu ⋮ → Edit saat status Review maupun Revise; Edit memperbarui versi terbaru yang sama tanpa menambah nomor versi atau mengubah status. Versi lebih lama hanya dapat dilihat, tidak dapat diedit. Kirim link revisi merupakan aksi terpisah pada versi terbaru berstatus Revise: membuat versi berikutnya dan mengembalikan status Review (ADR-0063). Kolom Creator dan Sync To Library tidak ditampilkan pada tabel portal Creator; Payment hanya dapat dilihat. Kiriman Approve terkunci bagi Creator. Menu ⋮ tanpa judul kolom berada di kanan tabel, ikut scroll horizontal, dan juga memuat Riwayat. File Google Drive yang sama tidak boleh dipakai ulang pada kiriman lain, termasuk file dari histori versinya: identitas dibandingkan melalui file ID canonical, bukan variasi URL atau hash isi file; duplikat ditolak sebelum pemeriksaan akses publik dengan pesan khusus Duplikat tanpa membocorkan identitas kiriman lain.

**Kode Creator / Kode Konten**:
Kode Creator permanen dialokasikan server (`CR-001`, `CR-002`, dst.). Setiap kiriman mendapat nomor berurutan per Creator (`CR-001-0001`); revisi, perubahan login, dan arsip tidak mengganti nomor kode. Awalan FR historis ditampilkan sebagai CR tanpa menulis ulang kode tersimpan; ID serta nomor urut tidak berubah. Digit adalah panjang minimum, bukan batas nomor. Kode tampilan bukan kredensial atau izin akses. ID Content library tetap terpisah melalui tautan `linkedContentId`.

**Diskusi Creator Space**:
Percakapan tersimpan per kiriman, dapat dibuka sebagai panel tambahan oleh pemilik kiriman dan reviewer berwenang. Setiap versi mempunyai room diskusi sendiri; tab preview menentukan room aktif dan pagination pesan dibatasi pada versi itu. Pesan lama tetap pada versi sumber, bukan dipindahkan ke room baru. Reply menyimpan relasi ke pesan chat dalam kiriman dan versi yang sama; kutipan nama/teks sumber tetap tersedia walau pesan sumber berada di halaman sebelumnya. Keputusan review tetap untuk versi terbaru, bukan otomatis versi yang sedang dipreview.

**Pesan status diskusi**:
Catatan otomatis atas pengiriman konten/revisi (Need Review) dan keputusan review (Approve/Need Revise), terikat ke versi yang bersangkutan. Tampil sebagai card kecil tanpa emoji dengan warna berbeda, tetap membawa avatar, nama pengirim, tanggal dan jam. Card status otomatis tidak dapat di-reply, baik melalui tombol, gesture, maupun API. Komentar biasa tetap dapat di-reply meskipun teksnya menyebut nama status. Riwayat lama tidak diubah menjadi pesan baru.

**Pengikut Diskusi**:
Creator pemilik kiriman serta staff yang pernah berkomentar atau berhasil memberi keputusan review (Approve/Need Revise). Mengikuti berlaku untuk seluruh versi kiriman, bukan assignment PIC atau bukti sedang online. Pengikut yang masih berhak mengakses kiriman menerima notifikasi langsung atas pesan orang lain saat aplikasi terbuka; pengirim tidak menerima notifikasi sendiri. Sebelum ada staff yang ikut, pesan Creator tidak disebarkan ke seluruh admin. Kolom Team tidak ditampilkan pada tabel. Angka merah di kolom Status menunjukkan total pesan Diskusi yang belum dibaca pengguna aktif untuk kiriman tersebut; klik angka atau memilih row/card yang memiliki unread langsung membuka Diskusi pada versi dengan unread paling awal, bukan selalu versi terbaru. Card Kanban menampilkan hitungan yang sama di ikon Diskusi. Keanggotaan pengikut tetap dipertahankan untuk notifikasi dan Riwayat, bukan dihapus bersama kolom tampilan.

**Notifikasi diskusi langsung**:
Pemberitahuan sementara saat pesan baru diterima aplikasi yang sedang terbuka. Buka diskusi menuju kiriman dan versi asal; munculnya pemberitahuan tidak berarti pesan sudah dibaca. Bukan inbox, email, atau push notification; pesan yang terlewat saat offline tidak diputar ulang sebagai notifikasi.

**Pesan diskusi belum dibaca**:
Pesan baru dari orang lain sejak indikator diaktifkan, dihitung terpisah untuk setiap pengguna dan versi kiriman. Pesan sendiri serta riwayat sebelum aktivasi tidak menambah hitungan. Melihat preview saja bukan membaca diskusi; pengguna membaca saat room dibuka dan pesan terbaru terlihat. Hitungan kiriman menjumlahkan versi yang belum dibaca; membuka indikator menuju versi dengan pesan belum dibaca paling awal. Membaca satu versi tidak menghapus hitungan versi lain atau milik pengguna lain.

**Sinkronisasi Creator Space**:
Pembaruan kiriman, diskusi, review, Payment dan tautan Library tampil pada layar pihak yang berhak tanpa refresh manual. Creator hanya menerima pembaruan miliknya. Setelah koneksi terputus, layar menyelaraskan ulang data dan menandai fallback sebagai Syncing (badge ungu dengan spinner). Pembaruan tidak membuang draft atau riwayat diskusi yang sedang dibaca. Mekanisme teknis dan batas verifikasi ada pada ADR-0046 serta panduan deployment.

**Review Creator Space**:
Keputusan Staff dengan akses Edit Creator Space atas versi terbaru suatu kiriman. Kolom Status dan tombol Approve/Need Revise di baris atas composer membuka dialog konfirmasi yang sama; Send menyimpan keputusan sekaligus pesan chat dalam satu transaksi. Need Revise (nilai internal rejected) memerlukan alasan; Approve boleh tanpa catatan. Retry request yang sama tidak membuat chat/keputusan ganda. Review lama tanpa pesan terkait tetap ditampilkan sebagai event histori. Tanggal, alasan, reviewer dan link versi lama tetap tersimpan; ringkasan Riwayat hanya menampilkan pelaku, aksi, versi dan waktu, bukan URL atau isi alasan setelah tanggal. Mengirim revisi mengembalikan status Need Review tanpa menghapus keputusan sebelumnya.

**Riwayat Kiriman**:
Ringkasan kronologis kiriman pertama, revisi dikirim, permintaan revisi, persetujuan, staff mulai mengikuti Diskusi, ditambahkan ke Library, dan pembayaran PAID. Chat dan aktivitas membaca pesan tidak masuk ringkasan. Kejadian mengikuti memakai waktu pertama pengikut tercatat, bukan setiap membuka Diskusi. Kejadian Library hanya ditampilkan bila ada catatan impor selesai yang cocok; nama pelaku tidak ditebak jika tidak tersimpan.

**Payment Creator Space**:
Pencatatan pembayaran manual per kiriman, bukan transfer uang. Kolom kosong sebelum Approve; setelah Approve tampil Ready To Pay sampai Staff dengan akses Manage Creator Space menandai PAID. Waktu dan staff pencatat disimpan server, tampil pada Riwayat. Creator portal hanya melihat miliknya. PAID tidak dapat dibatalkan lewat UI, tidak memicu impor ke library atau publikasi.

**Auto Register**:
Aksi Staff dengan akses Manage pada Creator Space dan minimal Edit pada Content melalui Library → Add to Library untuk menjadikan kiriman Approve sebagai Content dengan Creator yang sama. Penyalinan media kiriman dimulai sendiri begitu form dibuka dan semua slide langsung terlihat (ADR-0108); menutup form mempertahankan hasil salinan untuk dilanjutkan. Media yang siap belum menjadi Content. Setelah Produk, PIC Register, Metode Creation dan Tag opsional dilengkapi (serta opsional memilih **Akun Konten** + **Caption Publikasi** otomatis agar Content langsung siap masuk Planner Mingguan, ADR-0086), Simpan ke Library menunggu sisa penyalinan lalu membuat satu Content dan menautkannya ke kiriman. Bukan auto-publish dan bukan impor folder Google Drive. Detail staging, folder storage, recovery dan batas provider dijelaskan dalam ADR-0055/0056 serta panduan deployment.

### Tim

**Anggota Tim**:
Pelaku operasional yang terdaftar di Team — tipe `human` untuk staff atau `agent` untuk identitas Hermes. PIC registrasi Produk/Content dipilih dari anggota human aktif; nama historis tetap dipertahankan. Hanya human yang dapat memiliki Login dashboard.
_Avoid_: user, karyawan, PIC (itu peran pemakaian Anggota Tim, bukan entitas)

**Login**:
Kredensial masuk dashboard milik satu Anggota Tim bertipe human. Onboarding baru invitation-only (ADR-0054): admin membagikan link, penerima mengisi First Name dan Last Name wajib, email serta password sendiri lalu langsung aktif tanpa OTP. Email tetap belum terverifikasi kepemilikannya. Username otomatis dari nama lengkap tanpa spasi, unik dan stabil setelah perubahan nama; login menerima Username atau Email dalam satu field. Login = identitas: session menentukan nama di sidebar, bukan langkah "Kamu siapa?". Anggota tanpa Login tidak bisa masuk, Agent tidak boleh punya Login. Password lokal legacy hanya kompatibilitas development; akun enrolled tidak boleh fallback.
_Avoid_: akun (itu registry platform di /accounts), kredensial Akun, dash_member (atribusi lama)

**Level Akun**:
User, Admin, dan Founder (ADR-0062, penyempurnaan 2026-10-27). Founder adalah pemilik perusahaan yang diverifikasi IAM, selalu akses penuh dan hanya Founder yang mengatur izin serta level anggota. Admin mendapat Manage seluruh halaman tetapi bukan hak mengubah izin. User mengikuti matrix per halaman; Manage Team bukan izin mengubah akses. Undangan baru menjadi User. Pilihan level pada dialog hanya User/Admin; Founder tidak dapat dipilih. Peran fisik admin/editor/viewer tetap kompatibilitas internal, bukan tiga level yang ditampilkan kepada pengguna. Creator portal tetap realm terpisah, bukan Staff Admin.
_Avoid_: menganggap Admin halaman sama dengan Founder, jabatan

**Akses Halaman**:
Matrix Hide / View / Edit / Manage per halaman dashboard, termasuk Overview dan Documentation. Hide menolak lihat, View hanya baca, Edit tambah/ubah, Manage juga hapus/arsip/pengaturan. Founder mengaturnya lewat menu tiga titik → Akses; bukan Edit Anggota. Undangan baru mendapat View hanya Overview, Content, Brand Product; lainnya Hide. Minimal satu halaman harus terlihat; login/URL terlarang diarahkan ke halaman terlihat pertama. Izin eksplisit berlaku pada UI dan API, mengalahkan role lama. NULL hanya fallback kompatibilitas akun lama; key yang hilang pada map eksplisit adalah Hide. Dokumentasi publik agent tidak ikut ditutup.
_Avoid_: hanya menyembunyikan menu tanpa gate API, visibility-only

### Identitas Auth dan akses lintas aplikasi

**Identitas Staff Perusahaan**:
Identitas autentikasi terpusat milik satu staff, ditautkan eksplisit ke principal lokal beberapa aplikasi (ADR-0047). Satu UUID Auth dapat dipakai untuk Affiliate dan Konveksi; bukan berarti otomatis berhak membuka keduanya. Tidak mengganti ID Anggota Tim existing. Owner Affiliate fresh-start telah memakai Supabase; legacy hanya kompatibilitas bagi principal yang belum enrolled, bukan fallback bagi akun IAM.

**Keanggotaan Perusahaan**:
Hubungan aktif Identitas Staff Perusahaan dengan perusahaan ber-ID stabil. Bukan Peran aplikasi; pengelola perusahaan tidak otomatis admin semua aplikasi.

**Izin Aplikasi**:
Grant eksplisit untuk satu identity pada satu perusahaan dan aplikasi. Tanpa grant aktif, akses ditolak. Setelah lolos, Peran, Akses Halaman dan capability lokal tetap diperiksa; grant bukan izin semua aksi. Runtime memeriksanya pada session mapped (ADR-0048). Login owner Affiliate sudah dikonfirmasi; grant lintas aplikasi/SSO belum diverifikasi di produksi.

**Principal Lokal**:
Identitas operasional dalam aplikasi, misalnya ID Anggota Tim Affiliate yang tetap dirujuk history/PIC/Payment. Identity pusat dipetakan berdasarkan perusahaan + aplikasi; tidak dihubungkan hanya karena nama/email sama. Identity login portal freelancer terpisah dan tidak mendapat izin staff. Staff yang menjadi Creator untuk atribusi Content tetap dapat memakai identity staff; atribusi bukan login portal.

**Pengelolaan Akun Login**:
Company owner yang juga admin membuat link undangan Staff/Creator (ADR-0054), bukan mengisi identitas/password pengguna. Link 24 jam sekali claim dibagikan privat; penerima mengisi form lalu langsung aktif setelah provisioning dan binding undangan valid, tanpa kode email. Provider technical confirmation bukan bukti ownership; `emailVerified` aplikasi tetap `false`. Tanggal bergabung diisi server WIB saat registrasi, tidak muncul di dialog. Local principal dan IAM reservation atomic tanpa local password usable; pending/uncertain tidak memberi grant/login dan tidak retry create. Bantuan lupa password sementara dilakukan company owner yang juga admin melalui menu Aksi → Reset password pada Staff/Creator (ADR-0057), tanpa SMTP dan tanpa memverifikasi email secara implisit. Password lama tidak ditampilkan; sesi login lama diakhiri. Reset diri sendiri owner tidak tersedia di jalur ini. Recovery email app tetap hanya untuk akun dengan bukti ownership sebelumnya dan tidak diaktifkan oleh fitur bantuan ini. Flag app tidak memblokir recovery upstream Supabase, sehingga kebijakan provider perlu diperiksa sebelum SMTP/recovery diaktifkan. Username/email read-only pada edit profil; role/page/arsip tetap di Team. Session opaque dan pemisahan realm tetap berlaku. Existing owner production sudah login/logout/login ulang, tetapi invitation/SMTP/recovery/SSO baru belum dibuktikan nyata; undangan tersedia jika konfigurasi Supabase siap tanpa SMTP, sedangkan recovery email tetap flag default nonaktif.

**Shared Identity / SSO**:
Shared Identity berarti identitas/kredensial yang sama dapat digunakan beberapa aplikasi. SSO berarti login pusat dapat mengautentikasi aplikasi lain tanpa mengulang password melalui flow standar yang terverifikasi. Bukan membagikan cookie/secret ke seluruh subdomain. Keduanya belum diaktifkan; lihat ADR-0047 untuk compatibility dan session gates.

### Agent

**Hermes agent**:
Agent eksternal (Nous Research) yang menjalankan browser automation di Threads — mengeksekusi task dan berburu postingan viral — berkomunikasi dengan dashboard via REST API.
_Avoid_: bot, crawler

**Heartbeat**:
Sinyal hidup agent; tanpanya dashboard menandai agent offline.
