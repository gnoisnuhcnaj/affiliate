# 01 — Identitas ringan: pilih anggota tim setelah login

**What to build:** Setelah password dashboard benar, pengguna diminta memilih identitasnya dari daftar anggota tim **aktif** (staff/agent). Pilihan tersimpan di cookie sesi terpisah sehingga tidak ditanya ulang tiap membuka halaman, dan bisa diganti kapan saja lewat menu user di header (stub NavUser diaktifkan fungsinya). Tanpa permission per-orang — semua API tetap satu password; identitas murni untuk atribusi.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] Setelah login sukses, langkah pemilihan identitas muncul; hanya anggota berstatus aktif yang terdaftar
- [ ] Cookie identitas tervalidasi server-side: id harus milik anggota tim yang ada & aktif; invalid diabaikan seperti belum memilih
- [ ] Belum memilih identitas tidak memblokir akses halaman apa pun
- [ ] Menu user di header menampilkan identitas aktif dan bisa berganti identitas
- [ ] Test tingkat route/helper: cookie valid/invalid/kosong (pola prior art test api-auth)
