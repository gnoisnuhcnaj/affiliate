# Affiliate LivouGroup

Konteks domain dashboard kampanye affiliate Threads: dari foto produk dan link affiliate menjadi komentar berisi foto + link yang disebarkan agent ke postingan Threads yang ramai. Glosarium ini adalah sumber kebenaran istilah — gunakan istilah ini di issue, commit, dan percakapan; hindari sinonim yang terdaftar.

## Language

### Produk & Foto

**Produk**:
Produk brand yang terdaftar di registry, memegang Link Produk Langsung (Shopee wajib, TikTok opsional) dan maksimal satu Link Affiliate aktif per platform.
_Avoid_: item, barang

**Foto**:
Gambar di gallery yang menjadi bahan komentar posting. Satu foto terhubung ke paling banyak satu produk, atau berdiri sendiri (legacy).
_Avoid_: image, gambar, asset

**Foto Produk Tambahan**:
Slide 2..N milik satu Produk yang didaftarkan bersamaan saat Register Produk (Cover = slide 1). Aset khusus produk — tidak pernah muncul di Content; urutannya dikurasi lewat drag & drop di dialog registrasi maupun di strip carousel Brand Product. Foto Content yang di-link ke produk tidak termasuk slide carousel (lihat ADR-0004 revisi 2026-08-25).
_Avoid_: foto varian produk (bentrok dengan varian carousel), foto gallery

**Link Produk Langsung**:
URL katalog produk tanpa tracking afiliasi, langsung ke halaman produk di Shopee/TikTok. Fallback komentar saat Link Affiliate platform itu tidak ada; juga referensi tim. Shopee wajib saat register, TikTok opsional.
_Avoid_: link organik, clean link, URL produk (ambigu)

**Link Affiliate**:
URL afiliasi terlacak yang tertanam di komentar, dimiliki satu Akun Affiliate. Terdaftar per produk per platform; maksimal satu aktif per platform per produk. Diganti langsung saat link lama tidak aktif lagi — tanpa riwayat link lama.
_Avoid_: link, URL produk

**Akun Affiliate**:
Registrasi seseorang pada satu program afiliasi (Shopee ATAU TikTok — satu baris per program) yang generate link dan menerima komisi. Bukan kredensial login; cuma atribusi pemilik link.
_Avoid_: akun shopee/tiktok (ambigu dengan login), kreator, akun (itu Akun Threads)

**Link Efektif**:
Link yang benar-benar dipakai foto saat diposting, di-resolve LIVE dari kondisi produk terbaru saat task diambil: Link Affiliate platform itu bila ada, kalau tidak Link Produk Langsung. Foto tanpa produk memakai link legacy-nya sendiri. Perubahan link produk otomatis berlaku ke semua foto yang ter-link.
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

**Content**:
Aset konten siap publikasi yang wajib didaftarkan di halaman Content sebelum boleh diunggah — berbentuk single photo, carousel, atau reel. Satu Content bisa memfeature lebih dari satu Produk. File mentah/hasil editing tidak jadi bagian identitasnya.
_Avoid_: Materi, materi konten, aset, postingan

**Unggahan**:
Satu publikasi satu Content ke satu platform oleh satu Akun Sosmed, dengan link unggahan dan riwayat metriknya. Metrik terdiri dari engagement publik (hasil scraping) dan metrik commerce (sales, klik etalase — dari dashboard platform).
_Avoid_: post, Posting (itu komentar agent), share, konten (itu Content)

**Akun Sosmed**:
Akun di platform sosial (Instagram, TikTok, Facebook, Threads, Shopee) yang dipakai memublikasikan konten organik, dengan penanda siapa yang menanganinya — agent atau staff. Berbeda dari Akun Threads (milik agent untuk komentar) dan Akun Affiliate (pemilik link).
_Avoid_: Akun (itu Akun Threads), Akun Affiliate, profil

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

**Akun**:
Akun Threads milik agent yang dipakai berkomentar, dengan batas harian. Di UI berlabel "Akun Threads" untuk membedakan dari Akun Affiliate.
_Avoid_: user, profil, akun affiliate

### Tim

**Anggota Tim**:
Orang yang terdaftar sebagai pelaku operasional — tipe `staff` (eksekutor produksi & upload konten) atau `agent` (identitas Hermes). PIC Content dipilih dari anggota bertipe staff.
_Avoid_: user, karyawan, PIC (itu peran pemakaian Anggota Tim, bukan entitas)

### Agent

**Hermes agent**:
Agent eksternal (Nous Research) yang menjalankan browser automation di Threads — mengeksekusi task dan berburu postingan viral — berkomunikasi dengan dashboard via REST API.
_Avoid_: bot, crawler

**Heartbeat**:
Sinyal hidup agent; tanpanya dashboard menandai agent offline.
