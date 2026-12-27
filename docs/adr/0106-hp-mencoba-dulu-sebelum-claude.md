# ADR-0106: HP Mencoba Dulu, Claude Hanya Membetulkan

Tanggal: 2026-12-27
Status: diterima (mengubah cara mulai pada [ADR-0097](0097-alur-hp-hasil-kalibrasi-agent.md) dan [ADR-0098](0098-alur-upload-hasil-kalibrasi-agent.md))

## Konteks

Kalibrasi nyata di Galaxy A30 memakan 11,7 menit untuk TikTok (69 perintah, 25 gambar layar) dan 4,9 menit untuk Instagram (40 perintah). Hampir seluruhnya menunggu HP, sekitar 8 detik per perintah. Agent menelusuri setiap langkah walaupun langkahnya sudah dikenal, sedangkan aplikasi PC menjalankan alur yang sama dalam sekitar 2 menit tanpa AI.

HP baru juga terhambat dua hal: langkah dari HP lain hanya dipinjam bila sudah diaktifkan, dan kalibrasi menolak jalan bila akun di HP itu belum punya video sendiri.

## Keputusan

1. **HP mencoba dulu tanpa AI** (`tryFlow`). Tersedia sebagai *Coba di HP ini*, *Coba semua aplikasi*, dan alat `livou_try_phone_flow`. Tetap berhenti di depan tombol Posting.
2. **Langkah terbaik yang diketahui** (`lib/mobile-flow-starter.ts`) diambil dari HP terakhir yang lolos uji, diaktifkan atau belum. Tiap langkahnya dilengkapi pengenal dari HP lain dan daftar bawaan. Pengenal asli tetap di depan, karena ID versi lain bisa berarti tombol yang berbeda. Satu perbaikan otomatis membantu HP berikutnya.
3. **Bila berhenti, isi layarnya ikut dikirim** (kolom `mobile_flow_runs.failure_screen`). Agent bisa membetulkan langkah tanpa menyentuh HP.
4. **Agent hanya mengirim langkah yang berubah** (`fix`, `remove`), bukan seluruh daftar.
5. **Hasil ditunggu, bukan ditanyakan berulang:** `livou_get_phone_try` menahan jawaban sampai 45 detik dan selalu menyebut satu hal berikutnya yang harus dilakukan.
6. **Aturan menulis langkah berlaku umum:** ID, lalu tulisan tombol dalam bahasa Indonesia dan Inggris; tidak pernah posisi, merek, atau ukuran layar.
7. **Video contoh boleh dari akun lain**, karena uji tidak pernah menerbitkan. Akun aplikasinya tetap harus tertaut ke HP.

## Konsekuensi

- Satu migrasi: menambah satu kolom kosong. Aplikasi PC versi lama tetap bekerja, hanya tanpa isi layar saat gagal.
- Panduan ada di alat MCP itu sendiri, jadi sama untuk Claude, GPT, atau agent lain.
- Langkah yang lolos di HP lain bisa tetap gagal bila bahasa atau versi aplikasinya sangat berbeda. Itu yang diperbaiki agent, satu langkah per percobaan.
- Belum diuji di HP asli kedua.
