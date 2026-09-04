# 03 — Schema dan API antrean

**What to build:** Penyimpanan untuk Antrean Auto Schedule dan endpoint yang memperlihatkannya.
Satu tabel baru untuk antrean, kolom baru di tabel Akun untuk pemetaan mesin, dan endpoint
untuk membaca serta menyetujui baris. Memakai aturan dari tiket 02.

**Blocked by:** 02 — Aturan antrean

**Status:** resolved

- [ ] Tabel antrean: satu baris per Content × platform tujuan × Akun tujuan
- [ ] Baris menyimpan caption, tanggal, status, alasan gagal, id post di mesin, dan id Unggahan setelah jadi
- [ ] Kolom baru di tabel Akun: pemetaan ke integration mesin, status koneksi, dan waktu pemeriksaan terakhir
- [ ] Status koneksi bisa membedakan "terputus" dari "belum pernah dicek" — bukan hanya boolean
- [ ] Endpoint baca antrean memakai gate autentikasi yang sesuai (baca vs mutasi)
- [ ] Endpoint menyetujui satu baris dan menyetujui banyak baris sekaligus
- [ ] Endpoint sinkronisasi memanggil aturan dari tiket 02 dan menuliskan hasilnya
- [ ] Baris Unggahan dibuat dalam langkah yang sama dengan penandaan `completed` — sehingga `/uploaded` tidak pernah berisi unggahan yang tidak terjadi
- [ ] Migrasi terekam dan tidak merusak data yang sudah ada
- [ ] `pnpm test` hijau; `pnpm db:generate` menghasilkan migrasi yang bisa ditinjau

## Comments

- **Tabel antrean terpisah dari Unggahan** — disengaja. Baris Unggahan dibuat setelah
  `completed`, saat URL sudah tersedia. Ini menghindari kebutuhan mengubah kolom link
  Unggahan menjadi nullable (kolom itu NOT NULL, dan baris Unggahan tidak boleh ada tanpa
  link). Konsekuensinya: ada satu titik di mana antrean `completed` tetapi INSERT Unggahan
  gagal — harus ditangani di tiket ini, bukan ditunda.
- **Pemetaan Akun disimpan eksplisit**, bukan dicocokkan tiap kali dari username. Alasannya
  tercatat di tiket 02: dua Akun bisa berusername sama persis lintas platform.
- **Jangan menyimpulkan status koneksi dari field `disabled`** pada integration. Field itu
  hanya berarti integration tidak dimatikan; token bisa kedaluwarsa tanpa mengubahnya.
  Status yang jujur butuh pemanggilan nyata (tiket 06) dan waktu pemeriksaan terakhir.
- Endpoints mengikuti konvensi repo: baca memakai gate autentikasi saja, mutasi memakai gate
  peran. Halaman ini butuh peran editor untuk menyetujui.
- `unggahans` tidak punya constraint unik untuk (Content, platform, akun). Tidak menghalangi
  tiket ini, tetapi berarti duplikat masih mungkin lewat jalur lain.
