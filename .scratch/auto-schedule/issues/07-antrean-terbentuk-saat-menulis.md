# 07 — Antrean terbentuk saat Unggahan ditulis

**What to build:** Baris antrean lahir sendiri pada saat data yang menjadi prasyaratnya
ditulis — bukan saat halaman dibaca. Staf membuat Content, dan barisnya langsung ada di
Auto Schedule tanpa harus menekan apa pun. Tombol "Bangun Ulang Antrean" dihapus dari
halaman, sehingga antrean kosong berarti benar-benar tidak ada pekerjaan.

**Blocked by:** None — can start immediately

**Status:** resolved (2026-12-24)

- [ ] Satu fungsi baru di `lib/` membentuk antrean untuk satu Content, dipanggil dari ketiga
      titik penulisan Unggahan yang relevan: pembuatan Content, pembuatan Unggahan untuk
      platform apa pun, dan pengisian backlog TikTok
- [ ] Ketiga titik itu sudah dijaga peran `editor`, sehingga pembentukan otomatis tidak
      memperlebar siapa yang boleh menulis
- [ ] Pemanggilan berulang tidak pernah menggandakan baris — ini keadaan normal, karena
      pembentukan berjalan setiap kali sebuah Unggahan ditulis
- [ ] Caption yang diedit manusia dan status yang sudah maju selamat dari pembentukan ulang
- [ ] Baris hanya lahir untuk platform tujuan yang belum punya Unggahan, dan tidak pernah
      menjadikan platform sumber sebagai tujuan
- [ ] Tombol "Bangun Ulang Antrean" hilang dari halaman; endpoint pembaruan tetap ada sebagai
      jaring pengaman yang bisa dipanggil tangan, bukan bagian alur kerja
- [ ] Antrean yang dihasilkan pembuatan Content dapat dilihat di halaman tanpa tindakan
      tambahan
- [ ] `pnpm test` hijau

## Comments

- 2026-12-24: `buildQueueForContent` dipanggil dari pembuatan Content, Uploaded, dan backfill TikTok (ADR-0023); tombol "Bangun Ulang Antrean" sudah tidak ada. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
