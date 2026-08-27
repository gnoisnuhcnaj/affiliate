# Affiliate LivouGroup

Konteks domain dashboard kampanye affiliate Threads: dari foto produk dan link affiliate menjadi komentar berisi foto + link yang disebarkan agent ke postingan Threads yang ramai. Glosarium ini adalah sumber kebenaran istilah — gunakan istilah ini di issue, commit, dan percakapan; hindari sinonim yang terdaftar.

## Language

### Produk & Content

**Produk**:
Produk brand yang terdaftar di registry, memegang Link Produk Langsung (Shopee wajib, TikTok opsional) dan maksimal satu Link Affiliate aktif per platform.
_Avoid_: item, barang

<<<<<<< HEAD
**Content**:
Satu item aset di galeri tunggal halaman /Content — berjenis `single_photo` (satu gambar, bahan komentar posting), `carousel` (slide berurutan; Cover = slide 1 di kolom filename, slide 2..N di tabel photo_slides), atau `reel` (video; key-nya di video_filename). Satu Content terhubung ke paling banyak satu produk, atau berdiri sendiri (legacy). Hanya single_photo yang boleh masuk Koleksi dan payload task agent (lihat ADR-0007).
_Avoid_: image, gambar, asset, foto

**Judul**:
Nama tampilan satu item Content; wajib untuk carousel dan reel. Label tampilan memakai Judul dulu, lalu fallback "brand · product".
=======
**Foto**:
Satu-satunya library aset di halaman Content — satu baris aset berjenis `single_photo` (satu gambar, bahan komentar posting), `carousel` (slide berurutan; Cover = slide 1 di kolom filename, slide 2..N di tabel photo_slides), atau `reel` (video; key-nya di video_filename). Satu foto menampilkan **daftar produk berurutan** (tabel `photo_products`, snapshot saat link — lihat ADR-0008); wajib minimal satu produk. Hanya single_photo yang boleh masuk Koleksi dan payload task agent (lihat ADR-0007).
_Avoid_: image, gambar, asset

**Judul**:
Nama tampilan satu item library Foto; wajib untuk carousel dan reel. Label tampilan memakai Judul dulu, lalu fallback "brand · product" dari Produk Utama.
>>>>>>> main
_Avoid_: nama konten (ambigu), title

**Produk Utama**:
Produk pada posisi pertama daftar produk sebuah Foto (baris position 1 di `photo_products`). Menyumbang fallback label "brand · product", badge brand di tampilan daftar, dan `{link}` Template Caption saat konten ikut Koleksi (foto pertama koleksinya yang menentukan).
_Avoid_: produk andalan, main product, produk pertama (ambigu dengan urutan slide)

**Foto Produk Tambahan**:
Slide 2..N milik satu Produk yang didaftarkan bersamaan saat Register Produk (Cover = slide 1). Aset khusus halaman Brand Product; urutannya dikurasi lewat drag & drop di dialog registrasi maupun di strip carousel Brand Product. Slide carousel milik item library Foto adalah konsep terpisah (lihat ADR-0004 revisi 2026-08-25).
_Avoid_: foto varian produk (bentrok dengan varian carousel), foto gallery

**Link Produk Langsung**:
URL katalog produk tanpa tracking afiliasi, langsung ke halaman produk di Shopee/TikTok. Fallback komentar saat Link Affiliate platform itu tidak ada; juga referensi tim. Shopee wajib saat register, TikTok opsional.
_Avoid_: link organik, clean link, URL produk (ambigu)

**Link Affiliate**:
URL afiliasi terlacak yang tertanam di komentar, dimiliki satu Akun Affiliate. Terdaftar per produk per platform; maksimal satu aktif per platform per produk. Diganti langsung saat link lama tidak aktif lagi — tanpa riwayat link lama.
_Avoid_: link, URL produk

**Akun**:
Satu login milik tim di platform mana pun, tercatat di registry terpadu halaman /accounts: platform, username, email, password (terenkripsi), persona, PIC (lihat ADR-0009). Peran lama bukan lagi entitas berbeda — hanya cara pemakaian: dailyLimit terisi berarti dipakai agent berkomentar, jadi penanda peran tinggal kolom operasional.
_Avoid_: user, profil, credential

**Akun Affiliate**:
Peran sebuah Akun sebagai pemilik Link Affiliate — registrasi seseorang pada satu program afiliasi (Shopee ATAU TikTok) yang menerima komisi. Sekarang hanya sudut pandang di atas registry Akun, bukan tabel terpisah.
_Avoid_: akun shopee/tiktok (ambigu dengan login), kreator

**Akun Threads**:
Peran sebuah Akun yang dipakai agent berkomentar dengan batas harian (`dailyLimit` terisi).
_Avoid_: akun agent

**Tipe**:
Pembeda pengoperasian sebuah Akun: `agent` (dijalankan Hermes) atau `human` (dioperasikan orang). Default `human`; dipilih saat Edit, bukan saat daftar. Berbeda dari peran Akun Threads — dailyLimit menentukan pemakaian berkomentar, Tipe hanya klasifikasi kepemilikan (lihat ADR-0009).
_Avoid_: staff (nilai lama), Ditangani

**Link Efektif**:
<<<<<<< HEAD
Link yang benar-benar dipakai Content saat diposting, di-resolve LIVE dari kondisi produk terbaru saat task diambil: Link Affiliate platform itu bila ada, kalau tidak Link Produk Langsung. Content tanpa produk memakai link legacy-nya sendiri. Perubahan link produk otomatis berlaku ke semua Content yang ter-link.
=======
Link yang benar-benar dipakai saat diposting, di-resolve LIVE dari kondisi produk terbaru saat task diambil: Link Affiliate platform itu bila ada, kalau tidak Link Produk Langsung. Di-resolve per produk unggulan konten; `{link}` dan link top-level payload memakai Produk Utama foto pertama Koleksi (lihat ADR-0008). Perubahan link produk otomatis berlaku ke semua konten yang menampilkannya.
>>>>>>> main
_Avoid_: link aktif, current link

### Distribusi

**Koleksi**:
Album berisi foto gallery + template caption — bahan yang dipakai agent untuk menyusun satu komentar.
_Avoid_: album, kampanye, bundle

**Template Caption**:
Teks caption dengan placeholder `{link}` yang tersubstitusi link affiliate foto pertama saat task diambil agent.
_Avoid_: template teks

**Task**:
Perintah posting satu koleksi ke satu postingan viral dengan satu akun.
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

**Posting Tracker**:
Riwayat seluruh posting berhasil, ditampilkan kanban per akun.

### Publikasi Organik

**Halaman Content**:
Halaman `/content` — galeri tunggal berisi seluruh item **Content** (single_photo/carousel/reel, lihat ADR-0007). Tidak ada registrasi terpisah; tambah aset lewat "+ New Content" (satu form pane bersama; field kondisional per jenis — Jenis, Judul untuk carousel/reel).
_Avoid_: library content (tab lama), materi, aset, postingan

**Unggahan**:
<<<<<<< HEAD
Satu publikasi satu Content ke satu platform oleh satu Akun Sosmed, dengan link unggahan, riwayat metriknya, dan minimal satu Produk yang dipasarkan. Aturan brand: unggahan ke TikTok hanya boleh memasarkan produk dari satu brand; platform lain bebas mencampur brand. Metrik terdiri dari engagement publik (hasil scraping) dan metrik commerce (sales, klik etalase — dari dashboard platform).
=======
Satu publikasi satu item library Foto ke satu platform oleh satu Akun (peran publikasi organik; dulu "Akun Sosmed"), dengan link unggahan dan riwayat metriknya. Metrik terdiri dari engagement publik (hasil scraping) dan metrik commerce (sales, klik etalase — dari dashboard platform).
>>>>>>> main
_Avoid_: post, Posting (itu komentar agent), share, konten

**Persona**:
Karakter yang dimainkan sebuah Akun di platform-nya (mis. "ibu rumah tangga 30-an, suka promo") agar gaya posting konsisten antar penanggung jawab.
_Avoid_: karakter fiksi, bio

**PIC**:
Person in Charge — orang yang bertanggung jawab atas sebuah Akun. Bebas teks; bukan identitas login.
_Avoid_: owner, admin

**Arsip Akun**:
Cara akun "dihapus": disembunyikan dari tampilan default dengan `archivedAt`, tapi baris + riwayatnya tetap bisa dilihat. Pengganti hard delete untuk kredensial.
_Avoid_: hapus akun, soft delete (istilah teknis)

**Riwayat Akun**:
Catatan setiap perubahan nilai field sebuah Akun: nilai lama → baru + waktu, termasuk nilai password lama (terenkripsi). Tanpa atribusi pengubah karena auth dashboard bersama.
_Avoid_: audit log (itu activity log), changelog

**Buka Password**:
Aksi menampilkan password terenkripsi sebuah Akun. Wajib lewat dialog konfirmasi: pengetik nama sendiri sebagai pernyataan sadar; nama itu dicatat ke activity log.
_Avoid_: reveal (di UI), lihat password (tanpa jejak)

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

### Tim

**Anggota Tim**:
Orang yang terdaftar sebagai pelaku operasional — tipe `human` (eksekutor produksi & upload konten; dulu `staff`) atau `agent` (identitas Hermes). Sejak ADR-0007, PIC pada item library/produk adalah teks bebas — tidak lagi FK wajib ke anggota bertipe human.
_Avoid_: user, karyawan, PIC (itu peran pemakaian Anggota Tim, bukan entitas)

### Agent

**Hermes agent**:
Agent eksternal (Nous Research) yang menjalankan browser automation di Threads — mengeksekusi task dan berburu postingan viral — berkomunikasi dengan dashboard via REST API.
_Avoid_: bot, crawler

**Heartbeat**:
Sinyal hidup agent; tanpanya dashboard menandai agent offline.
