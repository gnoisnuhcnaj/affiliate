# Postnify sebagai mesin Auto Schedule

Tanggal: 2026-09-04
Status: diterima
Menggantikan: sebagian [ADR-0019](0019-quick-report-hanya-tiktok.md) (yang menyebut "Auto Schedule"
sebagai tempat platform non-TikTok, tanpa pernah menentukan mesinnya)

## Konteks

ADR-0019 mengunci Quick Report ke TikTok dan mengarahkan platform lain ke "Auto Schedule" —
istilah yang sejak itu hanya hidup sebagai tombol disabled di preview morph (tooltip "Segera
hadir"). Mesinnya tidak pernah ditentukan.

Pada 2026-09-02 CLI Postnify dipasang (commit `d0f0cc5`) sebagai skill agen, untuk uji coba
lewat CLI. Belum ada integrasi ke aplikasi.

Pertanyaan yang harus dijawab sebelum halaman Auto Schedule bisa dirancang:

1. Bisakah aplikasi web memanggilnya, atau cuma lewat CLI?
2. Apakah ia mengembalikan URL postingan? Status "completed + link muncul" bergantung
   sepenuhnya pada ini.
3. Bagaimana Akun di registry dihubungkan ke akun di Postnify?

## Investigasi

Postnify CLI ternyata pembungkus tipis di atas REST API publik. Endpoint yang diverifikasi
dengan kredensial nyata pada 2026-09-04:

```
GET  https://platform.postnify.com/api/public/v1/integrations
POST https://platform.postnify.com/api/public/v1/posts
GET  https://platform.postnify.com/api/public/v1/posts?startDate=…&endDate=…
Authorization: <api key>            ← header, nilai mentah (bukan "Bearer …")
```

Satu post percobaan dijadwalkan ke integration Threads `@arora.nathaly` dan dipantau sampai
tayang. Ini yang menentukan desain status:

| Saat | `state` | `releaseId` | `releaseURL` |
|---|---|---|---|
| baru dibuat | `QUEUE` | `null` | `null` |
| setelah tayang | `PUBLISHED` | terisi | `https://www.threads.com/@arora.nathaly/post/Dc2_KXoDje_` |

Jadi URL postingan tersedia, tetapi **tidak seketika** — ia muncul bersamaan dengan transisi
`QUEUE → PUBLISHED`. Itu berarti "completed" adalah hasil pemantauan, bukan hasil pemanggilan.

URL yang dikembalikan lolos validasi yang sudah ada: `detectPlatform` mengenali host
`threads.com` sebagai `threads`, dan `normalizePostUrl` menerimanya apa adanya. Tidak perlu
perubahan di `lib/api-unggahan.ts`.

Pemetaan Akun dicoba dengan mencocokkan `accounts.username` terhadap `integration.profile`
(keduanya tanpa awalan `@`, tidak peka huruf besar-kecil). Berhasil untuk `@arora.nathaly`.
Dua integration/akun lain tidak cocok karena memang belum terdaftar berpasangan.

## Keputusan

**Postnify dipakai sebagai mesin Auto Schedule**, dipanggil lewat REST API dari aplikasi —
bukan lewat CLI, bukan lewat Hermes agent.

Alasannya:
- API-nya publik dan memakai satu API key di header, jadi tidak perlu proses anak (child
  process) atau instalasi CLI di server produksi.
- Ia menangani penjadwalan sendiri (`type: 'schedule'` + `date`), jadi aplikasi tidak perlu
  menyimpan antrean waktu.
- Ia mengembalikan URL publik, yang dibutuhkan kolom `linkUpload`.

**Status baris antrean dipantau, tidak diasumsikan.** Satu post di Postnify bisa berada di
`QUEUE` (menunggu jadwal) atau `PUBLISHED` (tayang). Siklus yang dipakai:
`pending → progress → completed | failed`, dengan `completed` hanya ditetapkan setelah
`state === 'PUBLISHED'` DAN `releaseURL` terisi.

**Pemetaan Akun memakai kolom eksplisit di `accounts`, bukan pencocokan username.**
Pencocokan username berhasil dalam uji ini, tetapi:

- nilai `profile` ditentukan platform dan bisa berbeda dari username dashboard
  (`stylecewekmahal` vs nama tampilan "Style Cewek Mahal");
- dua Akun bisa punya username yang sama persis lintas platform — dalam data uji, akun TikTok
  dan Shopee keduanya bernama `LivouGroup Default`, sehingga username tidak bisa membedakan
  keduanya;
- pencocokan implisit tidak bisa mendeteksi akun yang terputus, hanya yang tidak cocok.

**Kolom status koneksi diisi dari Postnify, bukan disimpulkan.** API mengembalikan
`disabled: false`, yang hanya berarti integration tidak dimatikan — token bisa kedaluwarsa
tanpa mengubahnya. Status "terhubung" yang jujur butuh pemeriksaan berkala yang benar-benar
memanggil API.

## Yang sengaja TIDAK diputuskan sekarang

- **Siapa yang menjalankan pemantauan.** Belum ada scheduler di aplikasi ini; catatan di
  CLAUDE.md menyebut `crontab` masih kosong. Opsi yang tertunda: endpoint yang dipanggil
  cron eksternal, atau polling saat halaman dibuka. Ditentukan saat implementasi.
- **Frekuensi sinkronisasi status koneksi.** Usulan awal mingguan; belum diuji apakah
  kedaluwarsa token perlu deteksi lebih cepat.

## Konsekuensi

- Rute `/auto-schedule` menjadi halaman antrean; tombol Auto Schedule yang disabled di preview
  morph dihidupkan dan mengarah ke sana.
- Hermes agent tidak terlibat: kemampuannya berkomentar di postingan Threads yang ramai,
  bukan mempublikasikan unggahan (lihat `docs/openapi.json`).
- API key Postnify menjadi dependensi operasional baru — setara dengan `S3_*` dan
  `AGENT_API_KEY` yang sudah ada.
- `linkUpload` tetap NOT NULL di `unggahans`: baris Unggahan baru dibuat saat `completed`,
  saat URL sudah tersedia. Tidak perlu diubah jadi nullable.
