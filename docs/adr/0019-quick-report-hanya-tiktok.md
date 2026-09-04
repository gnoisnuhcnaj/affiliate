# Quick Report hanya untuk TikTok

Tanggal: 2026-09-03
Status: diterima — sebagian digantikan oleh [ADR-0020](0020-judul-quick-report-menyebut-platform.md) (2026-09-04), khusus keputusan judul panel; keputusan penguncian platform di bawah masih berlaku

## Konteks

Quick Report lahir sebagai formulir multi-platform: satu section per platform, tombol
"Tambah Platform", dan dropdown platform per section (lihat `.scratch/quick-report-popover/`).
Tujuannya mencatat unggahan yang **sudah** diposting tim secara manual, supaya metriknya masuk
ke `/Upload` tanpa harus lewat dialog unggahan lengkap.

Kenyataannya, hanya TikTok yang dicatat lewat jalur ini. Platform lain (Threads, Facebook,
Instagram, Shopee) rencananya dicatat lewat **Auto Schedule** — yakni tanggal diambil sebelum
unggahan terjadi. Menyediakan keduanya di satu formulir menimbulkan dua masalah:

1. **Dua jalur untuk satu hal.** Operator bisa mencatat unggahan Threads yang sama dua kali —
   sekali di Quick Report, sekali lewat Auto Schedule — dan `/Upload` tidak punya cara
   membedakan mana yang benar.
2. **Jalur yang setengah jadi.** Quick Report menolak tanggal masa depan
   (`lib/quick-report.ts`), jadi ia tidak bisa dipakai untuk menjadwalkan; Auto Schedule-lah
   tempatnya. Menawarkan platform lain di sini berarti menawarkan formulir yang sengaja tidak
   lengkap untuk kebutuhan itu.

## Keputusan

Kunci Quick Report ke satu platform, `tiktok` (`QUICK_REPORT_PLATFORM` di
`components/quick-report-popover.tsx`), dan hapus seluruh mesin multi-section:

- `emptySection()` menyematkan platform sejak awal, bukan divalidasi belakangan.
- Dropdown platform diganti **label statis** + keterangan "Platform lain lewat Auto Schedule."
- Tombol "Tambah Platform" dan tombol hapus per section dihapus.
- Judul panel tetap **"Quick Report"** — netral, agar tidak perlu diubah lagi kalau kelak
  platformnya bertambah. **(Digantikan ADR-0020, 2026-09-04: judul kini "Quick Report -
  TikTok".)**

Dipilih "label statis + keterangan" daripada sekadar menyembunyikan pilihan: operator perlu tahu
platform mana yang sedang dicatat, dan perlu tahu ke mana platform lain harus pergi. Keterangan
itu menjawab keduanya tanpa menambah kontrol.

## Kode yang terdampak

- `components/quick-report-popover.tsx` — konstanta `QUICK_REPORT_PLATFORM`, section tunggal,
  label statis, tanpa `addSection`/`removeSection`, tanpa `Separator` antar-section.
- `availableAccounts()` tidak lagi perlu mengecualikan akun yang diklaim section lain — dengan
  satu section tidak ada yang bersaing.

## Yang sengaja TIDAK diubah

`lib/quick-report.ts` tetap memvalidasi daftar platform penuh dan tetap menolak platform ganda.
Alasannya: helper itu murni dan sudah teruji (`tests/quick-report.test.ts`), dan ia memeriksa
aturan domain — bukan kebijakan UI. Mempersempitnya akan menghapus pengaman yang berguna bila
kelak Quick Report dibuka lagi untuk platform lain, dan akan membatalkan tes yang ada tanpa
keuntungan. Pembatasan dilakukan di lapisan komponen, tempat kebijakan itu berasal.

## Konsekuensi

- Satu unggahan TikTok per submit; label tombol kini tetap "Simpan Unggahan".
- Aturan TikTok yang sudah ada tetap berlaku dan kini selalu aktif: **satu unggahan satu brand**
  (`selectableProductIds`), serta link harus berasal dari TikTok.
- Kalau kelak platform lain perlu dicatat manual, cukup ubah `QUICK_REPORT_PLATFORM` atau
  kembalikan picker-nya — helper validasi sudah mendukungnya.
