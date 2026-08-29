# 04 — PIC jadi orang: auto-fill dari identitas + override manual

**What to build:** Unggahan menyimpan PIC sebagai referensi anggota tim (kolom nullable baru). Di dialog, PIC otomatis terisi dari identitas yang login (termasuk kasus identitas bertipe agent), dan tetap bisa dioverride manual lewat Select anggota tim aktif. Kolom tabel PIC menampilkan nama orang; baris lama tanpa PIC tetap menampilkan badge Agent/Staff dari penanda Akun Sosmed seperti sekarang.

**Blocked by:** 01 — butuh identitas login sebagai default; 03 — serialisasi edit dialog yang sama.

**Status:** resolved (2026-08-30) — kode & test selesai, QC browser belum

- [ ] Migration aditif kolom PIC nullable di unggahan merujuk anggota tim
- [ ] Dialog: default PIC = identitas cookie; Select override berisi anggota aktif saja
- [ ] List API + kolom tabel menampilkan nama PIC; baris null fallback badge Agent/Staff
- [ ] Test lib: simpan/ubah PIC, enrichment nama, perilaku baris lama

## Comments

- `unggahans.picMemberId` → `team_members.id` (nullable; baris lama jatuh ke badge
  Agent/Staff dari Akun Sosmed). Pre-fill datang dari identitas login
  (`/api/auth/identity`, ADR-0010), override manual via Select anggota tim aktif.
  Test: `tests/unggahan-pic.test.ts`.
