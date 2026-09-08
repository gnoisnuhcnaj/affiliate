# 04 — Kolom status koneksi mesin publikasi di tabel Akun

**What to build:** Tabel di halaman Akun memuat satu kolom yang memperlihatkan apakah Akun
itu terhubung ke mesin publikasi (Postnify). Staf melihat badge per baris tanpa membuka
apa pun — mana Akun yang siap dipakai Auto Schedule dan mana yang belum.

Kolom ini hanya menampilkan. Perubahan statusnya dikerjakan tiket 05 dan 06.

**Blocked by:** None — can start immediately

**Status:** resolved

- [ ] Satu kolom baru di tabel Akun, diletakkan setelah kolom Status yang sudah ada
- [ ] Badge memakai tiga nilai yang sudah didefinisikan: `connected` (Terhubung),
      `broken` (Terputus), `unknown` (Belum Terhubung)
- [ ] `unknown` tidak pernah ditampilkan sebagai kegagalan — bedanya dengan `broken`
      sengaja dijaga (lihat komentar di `db/schema.ts` pada kolom `postnify_status`)
- [ ] Tipe tampilan Akun dilebarkan dengan ketiga kolom mesin, karena saat ini
      nilainya dibuang sebelum sampai ke klien
- [ ] Akun yang diarsipkan tidak dikecualikan: statusnya tetap tampil apa adanya
- [ ] `pnpm test` hijau, dan QC browser dengan assertion DOM di task space `Affiliate-QC`
