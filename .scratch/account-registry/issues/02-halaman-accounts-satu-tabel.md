# 02 — Halaman /accounts satu tabel Registry Akun

**What to build:** Membuka /accounts kini menampilkan SATU tabel Registry Akun tanpa tab:
kolom Platform | Username | Email | Password | Persona | PIC | Status | Aksi. Operator bisa
tambah/ubah akun lewat dialog form (validasi pola attempted + FieldError), salin password
tersamar tanpa membukanya, Buka Password lewat AlertDialog yang mewajibkan mengetik nama
sendiri sebelum tombol konfirm aktif, melihat Riwayat Akun per baris, mengarsipkan
(konfirmasi AlertDialog) dan memulihkannya, serta toggle "Tampilkan arsip". Ketiga tab lama
dan komponennya tidak lagi dirender halaman ini (endpoint lamanya menyusul dibongkar di
tiket kontrak).

**Blocked by:** 01 — Fondasi Registry Akun

**Status:** ready-for-agent

- [ ] Halaman /accounts me-render tabel tunggal (shadcn Table) dari GET /api/accounts; tanpa
      Tabs; badge status (Aktif/Paused/Arsip) + ringkas dailyLimit bila ada
- [ ] Password selalu tersamar (••••); tombol salin bekerja tanpa membuka nilai; tombol mata
      membuka alur konfirmasi
- [ ] Dialog "+ Akun"/Edit: platform teks bebas + saran lima platform; username wajib; email/
      password/persona/PIC/dailyLimit/handledBy/status opsional sesuai konteks; submit tetap
      bisa diklik saat kosong → FieldError per field kurang (bukan disabled)
- [ ] Buka Password: AlertDialog + Input nama; tombol konfirm hanya aktif saat nama terisi;
      sukses menampilkan nilai & toast; ditolak/env kosong → pesan jelas
- [ ] Riwayat Akun dialog: daftar per-field lama → baru + waktu; entri password tampil
      tersamar dengan cara buka yang sama (alur konfirmasi nama)
- [ ] Arsip: AlertDialog konfirmasi → baris hilang dari default view; toggle "Tampilkan arsip"
      memunculkannya kembali + aksi Pulihkan; restore bentrok menampilkan pesan 409
- [ ] Komponen 3 tab lama tidak lagi diimpor halaman; QC browser (task space Affiliate-QC)
      untuk tambah → edit → riwayat → arsip → pulihkan; tsc/lint/suite hijau
