# ADR-0097: Alur HP diajarkan agent sekali, lalu dijalankan web sendiri

Tanggal: 2026-12-26
Status: diterima (melengkapi ADR-0089; alur upload ditambahkan oleh ADR-0098)

## Konteks

Setiap gerakan HP selama ini ditulis sebagai kode di Connector. ADR-0089 membuat *selector*
bisa diperbaiki tanpa deploy, tetapi **urutan langkahnya** tetap milik repo: tampilan aplikasi
yang berubah, atau pekerjaan baru seperti membaca performa Shopee, harus menunggu kita menulis
kode dan merilis Connector. Itu tidak bisa dijalankan bila aplikasi ini dipakai banyak pelanggan
dengan HP dan versi aplikasi yang berbeda-beda.

## Keputusan

Agent milik pelanggan (Claude Code lewat MCP `livou-mobile`) menjadi **guru**, bukan operator
harian. Ia mencari langkah yang berhasil di satu HP, menyimpannya sebagai satu versi **Alur HP**,
lalu Connector menjalankan versi itu berulang kali tanpa AI.

- **Langkah adalah data, bukan script.** Hanya aksi dalam daftar `connector/protocol/mobile-flow.ts`
  yang diterima. Tidak ada shell, koordinat mentah, atau kode dari agent.
- **Penjagaan tetap di kode kita.** Alur baca performa menolak tombol yang mengubah sesuatu (suka,
  ikuti, komentar, beli, hapus, dan sejenisnya) dua kali: saat disimpan, dan sekali lagi terhadap
  elemen asli yang akan ditekan. Alur harus membuka postingan dulu sebelum membaca angka.
- **Berlaku per HP, platform, dan jenis alur.** HP lain boleh memulai dari alur yang sudah jalan,
  tetapi tetap harus lulus uji sendiri.
- **Manusia yang mengaktifkan.** Agent hanya bisa menyimpan; versi baru otomatis diuji oleh
  Connector di HP yang sama. Setelah lolos dan angkanya terlihat, orang menekan *Pakai versi ini*
  di `/accounts` → Devices. Versi lama tetap ada untuk kembali.
- **Kemajuan terlihat langsung.** Agent melaporkan tiap langkah, Connector juga saat menguji.
  Bila gagal, langkah yang berhenti ditandai beserta layar HP saat itu, dan kalibrasi ulang
  dimulai dari langkah tersebut.
- **Rusak berarti langkahnya, bukan HP-nya.** Hanya ketidakcocokan layar yang dihitung. Setelah tiga
  kali berturut-turut pada lebih dari satu postingan, alur berhenti otomatis dan HP ditandai perlu
  kalibrasi. Satu postingan yang sudah dihapus tidak cukup untuk menyalahkan alur. Layar terkunci, sesi
  login habis, atau aplikasi tidak terpasang dicatat di Unggahan tanpa menyalahkan alur.
- **Unggahan selalu didahulukan.** Kalibrasi, uji, dan baca terjadwal ditolak atau ditunda bila HP
  sedang mengunggah atau punya jadwal dalam 10 menit. Selama agent belajar, pemeriksaan akun dan
  baca metrik lain di HP itu ikut berhenti.

Alur pertama adalah **Baca Performa Shopee** (`read_metrics`), karena hanya membaca dan belum
punya versi bawaan di Connector. Hasilnya masuk ke riwayat metrik Unggahan dengan sumber `agent`:
tiap 6 jam untuk Unggahan sampai 7 hari, lalu tiap 24 jam sampai 30 hari.

## Penyimpanan

`mobile_flows` menyimpan versi (maksimal satu yang aktif per HP + platform + jenis);
`mobile_flow_runs` menyimpan sesi belajar, uji, dan baca terjadwal yang gagal. Baca terjadwal
yang berhasil tidak menyisakan baris karena hasilnya sudah ada di riwayat metrik.

## Konsekuensi

- Menjadwalkan posting tidak membutuhkan agent. Yang dibutuhkan hanya PC kantor menyala dan HP
  tersambung; unggah tetap memakai alur bawaan Connector.
- Connector lama tidak mengenal aksi baru. Connector di PC kantor harus diperbarui sebelum uji
  pertama bisa berjalan; server tetap menerima Connector lama tanpa perubahan.
- Unggahan Shopee yang hanya punya link profil baru terbaca bila alurnya mencari lewat caption.
- Alur untuk mengunggah punya aturan sendiri, lihat ADR-0098.
