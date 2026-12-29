# ADR-0109: Upload Foto dan Carousel Lewat HP

Tanggal: 2026-12-29
Status: diterima; melengkapi ADR-0097, ADR-0098, dan ADR-0106

## Konteks

Upload lewat HP hanya mendukung satu video. Carousel selalu ditolak karena langkah bawaan memilih satu berkas saja, sehingga postingan akan kehilangan slide. TikTok dan Instagram menampilkan layar lain untuk foto, jadi langkah video tidak bisa dipakai ulang.

## Keputusan

1. **Foto punya alur sendiri**, `upload_photos`, di TikTok dan Instagram. Ia dikalibrasi, diuji, dan dipakai terpisah dari `upload_post` (video). Status Calibrated di kartu HP tetap menilai video.
2. **Satu langkah memilih semua foto** (`pick_photos`). PC menyalin slide terakhir lebih dulu, sehingga slide pertama menjadi berkas terbaru dan tampil pertama di galeri. HP menekan foto terbaru baris demi baris sesuai urutan itu. `firstPicked` dipakai bila aplikasi sudah memilih foto pertama sendiri.
3. **Jumlah harus cocok.** Alur berhenti bila foto yang terlihat kurang, atau bila tombol seperti "Berikutnya (5)" menyebut jumlah lain.
4. **Carousel hanya terjadwal ke HP yang langkah fotonya sudah dipakai.** Tidak ada langkah bawaan sebagai cadangan. Bila langkahnya berhenti, upload gagal tanpa menerbitkan apa pun.
5. **Carousel yang berisi video belum didukung** lewat HP dan tetap lewat Buffer atau manual.
6. **Aplikasi yang tidak terbuka dibuka sekali lagi.** Perintah buka bisa dilaporkan berhasil padahal HP tetap di layar utama (terlihat di Galaxy S22 dengan Shopee).

## Konsekuensi

- Langkah awal foto adalah tebakan dari langkah video. HP pertama kemungkinan perlu dibetulkan Claude; HP berikutnya memakai hasilnya.
- Semua foto harus terlihat di satu layar galeri, sekitar 12 sampai 15 foto.
- Urutan slide belum bisa dibaca otomatis dari layar terakhir. Orang yang memeriksanya sebelum menekan Pakai versi ini.
- Aplikasi PC versi lama tidak mengenal alur ini. Selama belum diperbarui, carousel gagal dengan aman.
