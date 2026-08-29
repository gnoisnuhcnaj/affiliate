# 02 — Akun Sosmed (tab ketiga /accounts)

**What to build:** Master data Akun Sosmed — akun platform sosial yang dipakai memublikasikan
Content, dengan penanda siapa penanganannya (agent/staff). Muncul sebagai **tab ketiga**
"Akun Sosmed" di halaman Akun, berdampingan dengan Akun Threads dan Akun Affiliate. Dedupe
case-insensitive per kombinasi nama+platform. Badge penangan tampil jelas di daftar.

**Blocked by:** None — can start immediately

**Status:** superseded (2026-08-30) — ADR-0009

- [ ] Skema `social_accounts`: nama/handle, platform (threads/facebook/instagram/tiktok/shopee), handledBy (agent|staff), status, catatan; dedupe case-insensitive nama+platform di level API
- [ ] Servis CRUD tervalidasi (pesan error Bahasa Indonesia), termasuk tolak duplikat case-insensitive dalam platform sama
- [ ] Tab ketiga di halaman Akun memakai pola tab Akun Affiliate yang sudah ada; tabel + dialog tambah/edit + AlertDialog untuk hapus
- [ ] Badge "agent"/"staff" dan status aktif/pause tampil di daftar
- [ ] Hapus akun sosmed yang masih dipakai Unggahan ditolak dengan pesan jumlah pemakaian (guard di servis, aman meski Unggahan belum ada)
- [ ] Test servis di seam PGlite: validasi, dedupe
- [ ] QC browser lolos (task space Affiliate-QC, tab ditutup semua)

## Comments

- 2026-08-25: AC "guard hapus akun sosmed yang dipakai Unggahan" dipindah ke tiket 05 — tabel
  Unggahan baru ada di sana, jadi guard wajib lahir bersama tabelnya (slice yang jujur).

## Comments

- Dibatalkan ADR-0009: tidak ada tabel `social_accounts`. Akun Sosmed menjadi baris registry
  `accounts` (platform bebas + saran lima platform), dengan `handledBy` = `agent` | `human`
  sebagai penanda penanganan. Migrasi 0018 mem-backfill lalu menjatuhkan tabel lamanya.
- Dedupe kini di-enforce DB: unique index `(platform, username)` untuk baris yang belum
  diarsipkan (bukan dedupe case-insensitive di level API seperti rencana awal).
