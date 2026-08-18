# Affiliate LivouGroup

Konteks domain dashboard kampanye affiliate Threads: dari foto produk dan link affiliate menjadi komentar berisi foto + link yang disebarkan agent ke postingan Threads yang ramai. Glosarium ini adalah sumber kebenaran istilah — gunakan istilah ini di issue, commit, dan percakapan; hindari sinonim yang terdaftar.

## Language

### Produk & Foto

**Produk**:
Produk brand yang terdaftar di registry, memegang link affiliate kanonik (Shopee wajib, TikTok opsional).
_Avoid_: item, barang

**Foto**:
Gambar di gallery yang menjadi bahan komentar posting. Satu foto terhubung ke paling banyak satu produk, atau berdiri sendiri (legacy).
_Avoid_: image, gambar, asset

**Link Affiliate**:
URL afiliasi terlacak (Shopee/TikTok) yang tertanam di komentar.
_Avoid_: link, URL produk

**Link Efektif**:
Link affiliate yang benar-benar dipakai sebuah foto saat diposting: snapshot link Shopee produk bila foto terhubung ke produk, kalau tidak link legacy-nya.
_Avoid_: link aktif, current link

**Snapshot Link**:
Salinan link + identitas produk (nama, brand) yang direkam ke foto pada momen foto di-link ke produk. Perubahan produk sesudahnya tidak menjalar ke foto.
_Avoid_: referensi, foreign key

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
Akun Threads milik agent yang dipakai berkomentar, dengan batas harian.
_Avoid_: user, profil

### Agent

**Hermes agent**:
Agent eksternal (Nous Research) yang menjalankan browser automation di Threads — mengeksekusi task dan berburu postingan viral — berkomunikasi dengan dashboard via REST API.
_Avoid_: bot, crawler

**Heartbeat**:
Sinyal hidup agent; tanpanya dashboard menandai agent offline.
