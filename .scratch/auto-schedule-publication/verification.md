# Laporan verifikasi (tiket 07)

Tanggal: 2026-09-10. Branch `main`, working tree lokal. Dev server di-host user.

## Hasil perintah

| Perintah | Hasil |
|---|---|
| `pnpm test --run` | **64 file, 659 test lolos** (baseline sebelum kerja: 57 file, 592 test) |
| `npx tsc --noEmit` | Bersih |
| `pnpm lint` | 0 error, 43 warning (warning pra-ada + peringatan ReUI vendored) |
| `pnpm build` | Berhasil; rute `/auto-schedule` terdaftar |

Test baru: `publication-draft` 9, `publication-stages` 14, `publication-dispatch` 8,
`wib-time` 7, `publication-manual` 9, `publication-dispatch-flow` 16, `publication-reconcile` 4.

## Bukti browser (task space `Affiliate-QC`, semua tab ditutup)

Halaman `/auto-schedule` dimuat tanpa error; `GET /api/auto-schedule` → 200 dengan
3 Content, 8 baris, 3 draft publikasi, `canEdit: true`, `engineConfigured: true`.

1. **Editor bersama** — `#pub-caption` dan `#pub-comment` ada; satu pasang editor
   untuk seluruh platform (bukan per baris). Label "Link affiliate (terkunci)"
   dan "Status Platform" tampil.
2. **Accordion** — dua trigger (`Threads`, `Shopee`), stepper hanya dimount di
   platform terbuka; ID `stepper-tab-*` unik.
3. **Stepper** — Threads: `Postingan utama` lalu `Komentar sendiri`. Status
   berasal dari server: sebelum data ada, keduanya `Menunggu`.
4. **Tombol** — Start Auto Post **disabled merah** karena
   `connection_unverified` ("Koneksi akun belum pernah diperiksa"); Manual Post
   dan Catat Komentar aktif.
5. **Alur manual end-to-end via API + readback** — simpan draft (200, revision 2);
   revisi basi ditolak **409**; catat main → `unggahanId` tercipta dan
   `lockedAt` terisi; catat komentar → tanpa `unggahanId` baru; readback
   menunjukkan `main:completed url`, `comment:completed url`, overall
   **Selesai**, draft terkunci.
6. **UI setelah tersimpan** — caption disabled, badge "Materi dikunci" tampil,
   kedua step `completed`, waktu berlabel **WIB**, tautan hasil main dan komentar
   tampil terpisah, tidak ada overflow horizontal.

## Batas yang jujur

- **Komentar otomatis belum dikirim.** Provider tidak mengekspos endpoint
  komentar, parent id, permalink, maupun webhook (lihat
  `provider-contract-findings.md`). Tombol auto hanya mengirim postingan utama;
  komentar dicatat manual dan UI menyatakannya terus terang. Tidak ada endpoint
  yang dikarang.
- **Facebook belum bisa hijau** pada data lokal: integration terhubung hanya
  `tiktok` dan `threads`. Shopee tetap merah: integrasi device di luar scope.
- **Satu klik main→comment** baru terwujud sebagian: main otomatis berjalan,
  komentar otomatis menunggu dukungan provider. Tidak diklaim selesai.
- Rekonsiliasi diuji dengan fake client; belum diuji terhadap Postnify nyata
  karena itu berarti posting sungguhan.
- Screenshot tidak diambil (mengikuti catatan memory: QC berbasis DOM + API
  readback lebih andal daripada screenshot yang rentan timeout).

## Perubahan

Schema: 2 tabel additive +1 migrasi (`0031_mature_ben_urich.sql`), tidak ada
tabel/kolom yang dihapus. Modul baru: `publication-draft`, `publication-stages`,
`publication-manual`, `publication-dispatch`, `publication-reconcile`,
`publication-status`, `wib-time`. Endpoint: `publications/[contentId]` (GET/PATCH),
`auto-post` (POST), `report-manual` (diubah jadi bertahap), `approve` PATCH
(dialihkan ke model tahap). Komponen: `auto-schedule-publication.tsx` baru,
`auto-schedule-manual-dialog.tsx` diubah, `auto-schedule-panel.tsx` dihubungkan,
`ui/accordion.tsx` + `reui/stepper.tsx` + 2 contoh ReUI terpasang.

## Status akhir

Implementasi selesai dan terverifikasi pada batas di atas. **Belum commit, belum
push, belum deploy, tidak ada posting nyata dan tidak ada penulisan ke
produksi** — menunggu permintaan eksplisit.
