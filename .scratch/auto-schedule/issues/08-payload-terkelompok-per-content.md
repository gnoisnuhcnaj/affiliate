# 08 — Payload antrean terkelompok per Content

**What to build:** Endpoint pembacaan antrean mengembalikan baris yang sudah terkelompok per
Content, bukan daftar datar. Setiap kelompok memuat identitas Content, kode Content, kunci
berkas pratinjau, dan baris-baris antrean milik Content itu — sehingga sisi klien tidak perlu
menyatukan kembali apa yang sebenarnya satu Content.

**Blocked by:** None — can start immediately

**Status:** superseded (2026-12-24) — ADR-0028

- [ ] Satu fungsi murni di `lib/` mengelompokkan baris antrean per Content, diuji tanpa
      database dan tanpa HTTP
- [ ] Setiap kelompok menyertakan kode Content dan kunci berkas pratinjau
- [ ] Pratinjau memakai kunci video untuk jenis reel, karena kolom berkas foto reel kosong —
      kartu reel tidak boleh tampil tanpa gambar
- [ ] Baris antrean yang dikirim ke klien tidak lagi membuang daftar produk, id post mesin,
      maupun id Unggahan
- [ ] Content tanpa kode Content dikelompokkan dengan benar dan tidak tergabung dengan
      Content lain hanya karena keduanya kehilangan kode
- [ ] Urutan dalam satu kelompok menaruh status yang butuh tindakan lebih dulu
- [ ] Spesifikasi OpenAPI diperbarui bersamaan dengan perubahan bentuk respons
- [ ] `pnpm test` hijau

## Comments

- 2026-12-24: payload per Content kini dibentuk untuk Workspace.
