# 05 — Unggahan + halaman /uploaded

**What to build:** Inti fitur Uploaded: staff mendaftarkan Unggahan dengan memilih Content yang
sudah terdaftar, menempel link upload (platform otomatis terdeteksi dari URL), memilih Akun
Sosmed (disarankan otomatis dari handle yang terbaca di URL), tanggal upload default hari ini.
Halaman `/uploaded` menampilkan table super-lengkap semua Unggahan (Content, badge platform,
Akun Sosmed + badge penangan, tanggal upload, link buka/salin) dengan filter platform & rentang
tanggal. Detail sheet untuk edit/hapus. Aturan proteksi data aktif di tiket ini: hapus Content
yang masih punya Unggahan ditolak dengan pesan jumlah unggahan. Nav "Uploaded" masuk grup
Monitoring.

**Blocked by:** 02, 03

**Status:** ready-for-human

- [x] Skema `unggahans`: contentId, platform, socialAccountId, linkUpload, uploadedAt (default hari ini, editable), catatan; satu Content boleh banyak Unggahan termasuk repost platform sama (migrasi 0012)
- [x] Servis tervalidasi: contentId & socialAccountId & linkUpload wajib; platform harus salah satu dari lima; deteksi platform dari host/pola URL; suggestion akun dari handle di URL (override manual tetap bisa)
- [x] Guard hapus: Content ber-Unggahan ditolak dengan pesan jumlah; Akun Sosmed yang masih dipakai Unggahan juga ditolak dengan pesan jumlah pemakaian (pindahan dari tiket 02); hapus Unggahan berjalan normal
- [x] Form Unggahan: picker Content terdaftar, input URL dengan auto-detect, select Akun Sosmed, date input; pola validasi attempted-flag + FieldError
- [x] Table shadcn super-lengkap + filter platform & rentang tanggal (DatePicker range locale id) + kolom aksi buka/salin link
- [x] Detail edit/hapus via dialog Field-pattern (edit inline dari tabel, bukan sheet — lebih sedikit klik)
- [x] Nav "Uploaded" di grup Monitoring; halaman terlindungi auth dashboard seperti halaman lain
- [x] Test servis di seam PGlite: validasi, dedupe tak-perlu (repost boleh), guard hapus, deteksi platform & suggestion akun
- [ ] QC browser lolos: daftar unggahan end-to-end (task space Affiliate-QC, tab ditutup semua)

## Comments

- 2026-12-24: kode selesai; tersisa QC browser dengan object storage aktif.
