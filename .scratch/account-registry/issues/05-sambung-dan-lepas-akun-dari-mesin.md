# 05 — Sambungkan dan lepas Akun dari mesin publikasi

**What to build:** Dari baris Akun, staf bisa menyambungkan Akun itu ke akun milik mesin
publikasi, atau melepaskannya. Tanpa ini, kolom status (tiket 04) tidak pernah bisa berubah:
endpoint untuk menyambung dan melepas sudah ada dan lengkap, tetapi tidak ada satu pun
antarmuka yang memanggilnya — sehingga semua Akun akan selamanya tertulis "Belum Terhubung".

Integration id yang dimasukkan berasal dari dashboard mesin, bukan dibuat di sini.

**Blocked by:** 04 — Kolom status koneksi mesin publikasi

**Status:** resolved

- [ ] Menu "Sambungkan ke Mesin" di dropdown aksi baris, untuk Akun yang belum punya mapping
- [ ] Menu "Lepas dari Mesin" untuk Akun yang sudah punya mapping
- [ ] Dialog meminta integration id; mengikuti aturan repo bahwa tombol tidak pernah
      disabled karena field kosong — klik menandai `attempted` lalu menampilkan FieldError
- [ ] Integration id kosong ditolak, dan Akun yang tidak ditemukan ditolak
- [ ] Setelah disambungkan, status Akun kembali ke "Belum Terhubung" secara sengaja —
      menyambungkan bukan memverifikasi (lihat `linkAccountToIntegration`)
- [ ] Melepaskan menghapus mapping dan mengembalikan status ke "Belum Terhubung"
- [ ] `pnpm test` hijau, dan QC browser dengan assertion DOM di task space `Affiliate-QC`
