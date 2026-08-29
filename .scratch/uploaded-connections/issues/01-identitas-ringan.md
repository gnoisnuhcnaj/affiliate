# 01 — Identitas ringan: pilih anggota tim setelah login

**What to build:** Setelah password dashboard benar, pengguna diminta memilih identitasnya dari daftar anggota tim **aktif** (staff/agent). Pilihan tersimpan di cookie sesi terpisah sehingga tidak ditanya ulang tiap membuka halaman, dan bisa diganti kapan saja lewat menu user di header (stub NavUser diaktifkan fungsinya). Tanpa permission per-orang — semua API tetap satu password; identitas murni untuk atribusi.

**Blocked by:** None — can start immediately.

**Status:** superseded (2026-08-30) — ADR-0010

- [ ] Setelah login sukses, langkah pemilihan identitas muncul; hanya anggota berstatus aktif yang terdaftar
- [ ] Cookie identitas tervalidasi server-side: id harus milik anggota tim yang ada & aktif; invalid diabaikan seperti belum memilih
- [ ] Belum memilih identitas tidak memblokir akses halaman apa pun
- [ ] Menu user di header menampilkan identitas aktif dan bisa berganti identitas
- [ ] Test tingkat route/helper: cookie valid/invalid/kosong (pola prior art test api-auth)

## Comments

- Dibatalkan oleh ADR-0010: login dashboard kini per-staff (username + password + peran),
  jadi identitas tidak lagi dipilih setelah satu password bersama. Nama PIC diambil dari
  sesi login; `/api/auth/identity` mengembalikan member sesi beserta perannya yang dibaca
  dari DB per-request.
- Warisan yang tetap dipakai: PIC Unggahan tersimpan sebagai `unggahans.picMemberId`
  (orang sungguhan di `team_members`), bukan teks bebas.
