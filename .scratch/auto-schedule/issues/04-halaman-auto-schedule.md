# 04 — Halaman /auto-schedule

**What to build:** Halaman yang menampilkan Antrean Auto Schedule dan memungkinkan persetujuan.
Tabel berisi satu baris per Content × platform tujuan, lengkap caption dan tanggal, dengan
persetujuan per baris maupun pilihan banyak. Tombol Auto Schedule di preview morph dihidupkan
dan mengarah ke halaman ini.

**Blocked by:** 03 — Schema dan API antrean

**Status:** resolved

- [ ] Halaman menampilkan antrean: Content, platform tujuan, Akun tujuan, caption, tanggal, status
- [ ] Caption bisa disunting sebelum disetujui
- [ ] Tanggal bisa diubah sebelum disetujui; default hari ini
- [ ] Persetujuan per baris lewat tombol pada baris
- [ ] Persetujuan banyak sekaligus lewat checkbox dan aksi massal — mengikuti pola tabel yang sudah ada di halaman Unggahan
- [ ] Baris `failed` terlihat dengan alasannya dan bisa diulang
- [ ] Baris `completed` menampilkan URL publiknya
- [ ] Halaman masuk ke registry halaman sehingga Akses Halaman berlaku, dan ke navigasi sidebar
- [ ] Peran viewer bisa membaca tanpa bisa menyetujui; editor bisa menyetujui
- [ ] Tombol Auto Schedule di preview morph tidak lagi disabled dan mengarah ke halaman ini
- [ ] Komponen UI 100% shadcn native sesuai aturan repo
- [ ] QC browser di task space `Affiliate-QC` dengan assertion DOM, lalu tutup semua tab

## Comments

- **Nama rute memakai "Auto Schedule" walau isinya menyalin, bukan menjadwalkan.** Nama itu
  sudah tercatat di ADR-0019 dan sudah terpasang di UI sebagai tombol disabled; menggantinya
  sekarang membuat catatan lama sulit dilacak. ADR-0021 mencatat ketidakcocokan ini.
- **Tata letak tidak diuji dengan Vitest** — sesuai kebiasaan repo, verifikasi lewat QC
  browser dengan assertion DOM, bukan screenshot.
- Jangan lupa menambahkan rute ke registry halaman: kalau tidak, guard server akan
  me-redirect akses langsung via URL, dan sidebar tidak akan menampilkannya.
- Pola persetujuan massal sudah ada di halaman Unggahan — tiru itu, jangan buat pola baru.
