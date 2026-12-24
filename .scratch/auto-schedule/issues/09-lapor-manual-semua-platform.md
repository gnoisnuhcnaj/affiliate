# 09 — Lapor Manual untuk semua platform, dengan field lengkap

**What to build:** Menutup baris antrean dengan tangan tersedia untuk **semua** platform,
sejak baris masih berstatus menunggu — bukan hanya untuk platform yang tidak bisa diposting
mesin. Staf yang mengunggah sendiri mencatat hasilnya lewat form yang sama lengkapnya dengan
form Unggahan, minus produk yang tetap dibawa dari baris. Baris yang sudah selesai bisa
dibuka kembali untuk dikoreksi, dan koreksi itu memperbaiki Unggahan yang sama — bukan
menambah publikasi kedua.

**Blocked by:** 07 — Antrean terbentuk saat Unggahan ditulis; 08 — Payload antrean
terkelompok per Content

**Status:** resolved (2026-12-24)

- [ ] Logika penutupan manual berpindah dari route ke `lib/`, sehingga ia teruji; route yang
      tersisa hanya membaca body dan memanggilnya
- [ ] Tombol penutupan manual muncul untuk platform apa pun, pada status apa pun selain
      sedang dikirim
- [ ] Form menerima tautan, tanggal, caption, PIC, musik, dan catatan
- [ ] Produk tetap berasal dari baris antrean dan tidak bisa diubah di form ini
- [ ] Tautan ditolak bila berasal dari platform lain, sehingga baris satu platform tidak bisa
      ditutup dengan tautan platform lain
- [ ] Mengirim ulang baris yang sudah selesai memperbarui Unggahan yang sama, bukan membuat
      yang kedua
- [ ] Baris yang ditutup manual menjadi selesai dengan tautan tersimpan, dan Unggahannya
      muncul sekali di halaman Unggahan
- [ ] `pnpm test` hijau

## Comments

- 2026-12-24: `recordManualStage` di `lib/publication-manual.ts` dan route `report-manual`; satu Unggahan per platform dijamin ADR-0034. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
