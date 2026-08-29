# 01 — Master Tim (Anggota Tim)

**What to build:** Halaman `/team` untuk mengelola Anggota Tim — daftar orang pelaku operasional
dengan tipe `staff` atau `agent`. Admin bisa menambah, mengubah, menonaktifkan, dan melihat
daftarnya dalam tabel. Anggota bertipe staff nantinya menjadi satu-satunya kandidat PIC Content;
nama agent juga didaftarkan di sini supaya penanda "ditangani agent" merujuk nama nyata. Nav baru
"Tim" di grup Sistem.

**Blocked by:** None — can start immediately

**Status:** resolved (2026-08-30) — QC browser belum

- [ ] Skema `team_members`: nama, tipe staff|agent, status aktif/nonaktif, catatan; migration ter-generate & auto-apply
- [ ] Servis CRUD tervalidasi di lapisan lib: nama wajib, tipe harus staff|agent, pesan error Bahasa Indonesia
- [ ] PIC-suitability: fungsi servis menyediakan daftar anggota bertipe staff saja untuk kebutuhan dropdown PIC di tiket berikutnya
- [ ] Halaman `/team`: tabel + dialog tambah/edit + konfirmasi hapus via AlertDialog (pola master-data yang ada)
- [ ] Nonaktifkan anggota tidak menghapus barisnya (riwayat atribusi aman)
- [ ] Test servis di seam PGlite: validasi, CRUD, filter tipe staff
- [ ] QC browser lolos (task space Affiliate-QC, tab ditutup semua)

## Comments

- Tabel `team_members` hidup dan sudah melebar jauh dari rencana awal: ADR-0010 menambahkan
  `username`, `passwordHash`, `role` (admin/editor/viewer) dan `allowedPages` (ADR-0011).
  Nilai `type` adalah `human` | `agent` — `staff` sudah di-rename 2026-08-26.
- Halaman `/team` (komponen `components/team-panel.tsx`) mengelola anggota + hak akses
  halaman; anggota dinonaktifkan, tidak pernah dihapus, supaya atribusi riwayat tetap aman.
- Daftar PIC memakai helper yang memfilter anggota aktif — dipakai Unggahan, Content,
  produk, dan Akun.
