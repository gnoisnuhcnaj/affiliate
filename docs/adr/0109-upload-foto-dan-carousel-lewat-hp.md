# ADR-0109: Upload Foto dan Carousel Lewat HP

Tanggal: 2026-12-29
Status: diterima; melengkapi ADR-0097, ADR-0098, dan ADR-0106

## Konteks

Upload lewat HP hanya mendukung satu video. Carousel selalu ditolak karena langkah bawaan memilih satu berkas saja, sehingga postingan akan kehilangan slide. TikTok dan Instagram menampilkan layar lain untuk foto, jadi langkah video tidak bisa dipakai ulang.

## Keputusan

1. **Foto punya alur sendiri**, `upload_photos`, di TikTok dan Instagram. Ia dikalibrasi, diuji, dan dipakai terpisah dari `upload_post` (video). Status Calibrated di kartu HP tetap menilai video.
2. **Foto berada di album sendiri bernama username akun yang memposting**, yang hanya berisi foto satu Content. PC membuat dan menghapusnya; latihan tanpa akun memakai nama KontenUji. Di dalam langkah, namanya ditulis `{album}` dan diisi PC. HP membuka album itu lebih dulu. Alur berhenti bila jumlah foto di layar tidak persis sama, sehingga foto pribadi pemilik HP tidak pernah bisa ikut terpilih. Saat ditelusuri, foto terbaru di HP uji ternyata tangkapan layar pribadi, jadi "ambil yang terbaru" tidak cukup aman.
3. **Satu langkah memilih semua foto** (`pick_photos`). PC menyalin slide terakhir lebih dulu, sehingga slide pertama tampil pertama di album. HP menekan foto baris demi baris sesuai urutan itu. `firstPicked` dipakai bila aplikasi sudah memilih foto pertama sendiri.
4. **Video memakai album yang sama** di TikTok, Instagram, dan Shopee, dengan alasan yang sama. Lolos uji di Galaxy S22 (2026-12-29). HP yang alurnya lebih lama perlu dicoba ulang supaya mendapat langkah album.
5. **Hasilnya diperiksa.** Alur berhenti bila tombol seperti "Berikutnya (5)" menyebut jumlah lain, atau bila nomor di foto (TikTok menulis 1, 2, 3) tidak sesuai urutan slide.
6. **Carousel hanya terjadwal ke HP yang langkah fotonya sudah dipakai.** Tidak ada langkah bawaan sebagai cadangan. Bila langkahnya berhenti, upload gagal tanpa menerbitkan apa pun.
7. **Carousel yang berisi video belum didukung** lewat HP dan tetap lewat Buffer atau manual.
8. **Promo aplikasi ditutup sendiri.** Bila langkah menunggu sesuatu dan layar tertutup promo, HP menekan "Lain kali" atau padanannya sekali. Hanya tombol yang seluruh tulisannya cocok.
9. **Aplikasi yang tidak terbuka dibuka sekali lagi.** Perintah buka bisa dilaporkan berhasil padahal HP tetap di layar utama (terlihat di Galaxy S22 dengan Shopee dan TikTok).

10. **Tidak ada langkah cadangan untuk HP yang sudah dikalibrasi**, mengubah ADR-0098. Langkah bawaan mengambil video terbaru di galeri, yang bisa saja video pribadi. Bila langkah hasil kalibrasi berhenti, rusak, atau tidak bisa diambil dari server, upload gagal sebelum ada yang terbit. Langkah bawaan hanya jalan di HP yang belum punya versi yang dipakai.

## Konsekuensi

- Langkah awal foto lolos uji di Galaxy S22 pada TikTok dan Instagram (2026-12-29), tanpa menerbitkan apa pun. Posting sungguhan belum diuji.
- Semua foto harus terlihat di satu layar album: 9 di TikTok, sekitar 11 di Instagram.
- Instagram tidak menulis nomor yang bisa dibaca, jadi orang memeriksa urutannya sebelum menekan Pakai versi ini.
- Aplikasi PC versi lama tidak mengenal alur ini. Selama belum diperbarui, carousel gagal dengan aman.
