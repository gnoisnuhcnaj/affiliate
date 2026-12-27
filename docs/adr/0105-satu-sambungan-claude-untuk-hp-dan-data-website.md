# ADR-0105: Satu Sambungan Claude untuk HP dan Data Website

Tanggal: 2026-12-27
Status: diterima (mengganti butir 1 dan 5 pada [ADR-0104](0104-menghubungkan-claude-tanpa-istilah-teknis.md))

## Konteks

Menggerakkan HP dan membaca data website memakai dua sambungan berbeda, sehingga orang harus memilih. Sambungan data juga menawarkan delapan izin, padahal sebagian besar tidak membuka alat apa pun: Brand & Product, Uploaded, Creator Space, dan Account tidak berpengaruh, dan izin mengisi Viral Hunting menunjuk nama alat yang salah.

## Keputusan

1. **Satu sambungan** (`/api/agent-mcp/native`) untuk HP dan data website. Tidak ada pilihan tujuan atau daftar izin saat menyambung.
2. **Alat data baru**, hanya membaca: `livou_list_content`, `livou_list_products`, `livou_list_accounts`, `livou_list_uploads`. `listUnggahanMetricsQueue` dan `reportUnggahanMetrics` ikut tersedia untuk mencatat angka performa. Password, email, dan data KTP tidak pernah dikirim.
3. **Sekali Izinkan, keduanya aktif**, dan halaman izin menyebutkannya. Hanya pemilik yang bisa memberi data website, sama seperti sebelumnya. Orang lain yang mengelola HP hanya memberi akses HP, dan halamannya tidak menyebut data website.
4. **Sambungan yang sudah ada tidak diperluas diam-diam.** Orang dulu hanya menyetujui akses HP, jadi pemilik menyalakannya sendiri lewat sakelar *Data website*.
5. Izin disimpan di `app_settings` (`agent_website_access_v1`) sebagai daftar ID sambungan, dan dicek ulang setiap alat dipanggil. Tanpa migrasi.
6. **Pengaturan ada di kartunya langsung:** HP yang dipakai, sakelar data website, masa berlaku, dan cabut akses.
7. Sambungan data lama (`/api/mcp/s/[token]`) tetap bekerja dan bisa diatur atau dicabut. Membuat yang baru tidak lagi ditawarkan.

## Konsekuensi

- Data website lewat Claude ikut bergantung pada PC kantor: bila PC atau semua HP mati, sambungannya tidak bisa dibuka.
- Claude belum bisa mengubah konten, produk, atau jadwal di website. Alatnya memang belum ada, dan tampilannya tidak menjanjikan itu.
