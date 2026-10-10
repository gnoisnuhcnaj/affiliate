# Audit Pre-publish — 2026-10-09

## Status implementasi setelah audit

**Perbaikan runtime sudah diterapkan dan lolos verifikasi otomatis serta browser functional QC Chromium; verifikasi visual screenshot, Safari, dan rollout produksi belum tuntas.** Bagian temuan di bawah adalah rekaman audit awal, bukan daftar seluruh defect yang masih terbuka.

| Perbaikan | Status |
|---|---|
| Session secret produksi / fallback node-proxy | Fixed; fail-closed 503 pada API/proxy, page gate menolak; signing secret kosong ditolak |
| DATABASE_URL produksi | Fixed; menolak PGlite sebelum lock/init, build tetap skip DB |
| Gate TikTok dan akun arsip | Fixed; kandidat memakai Akun Konten, TikTok opsional, availability memfilter arsip |
| N+1 kandidat/stages | Fixed; batch reads dan conflict-safe insert stages |
| Client credential imports | Fixed; metadata client-safe terpisah, server-only guard; regression graph PASS |
| Duplikat/atomic Unggahan | Fixed; unique migration 0040, domain conflict, transaksi parent+produk/cart |
| Lint | **0 errors / 84 warnings existing** |
| Dependency audit produksi | **0 advisories** setelah Next/eslint 16.3.8, SDK 1.32.1, patch transitif terarah |
| Lisensi font | User mengonfirmasi sudah berlisensi; komentar stale diperbaiki, font tidak diganti |

Verifikasi final: **1.009 tests / 87 files PASS**, `tsc --noEmit` PASS, `pnpm build` PASS, `pnpm lint` EXIT 0, `pnpm audit --prod` EXIT 0, `git diff --check` PASS. Browser QC dilakukan kemudian pada user-hosted dev server port 3000, CWD project terverifikasi. Tidak menjalankan test/build bersamaan dev server.

**Pengukuran:** test batch kandidat membandingkan 1 vs 6 Content; sebelum fix jumlah SELECT 7 → 37, setelah fix tetap **7 → 7** (termasuk pembacaan affiliate links tambahan). Workspace membandingkan 1 vs 6 queue dengan stages missing; sebelum fix 14 → 24 SELECT, setelah fix tetap konstan. Production static chunks kini **tidak mengandung `createCipheriv`/`createDecipheriv`**. Chunk awal 445.609 raw /132.960 gzip yang membawa jalur kredensial tidak muncul; ini bukan klaim penghematan byte per-route atau LCP karena Network browser belum diukur.

Migration `0040_cold_cammi.sql` tidak menghapus data; ia menolak duplikat existing dengan pesan preflight. Test membuktikan refusal mempertahankan kedua row legacy, concurrent create satu sukses/satu conflict, dan rollback parent ketika FK produk gagal. Sebelum deploy wajib preflight read-only + backup/restore sesuai `docs/deploy-openship.md`. Tidak ada akses database produksi, rotasi secret, penghapusan backup, commit, push, atau deploy dalam sesi ini.

### Sisa pekerjaan

1. Selesaikan verifikasi visual dan Safari bila tersedia. Functional QC Chromium selesai (rincian di bawah); submit manual dan login role nyata belum diuji di browser karena tidak ada anggota tim aktif/session secret lokal. Regression tests menutup seams tersebut, bukan pengganti klaim browser login berhasil.
2. Verifikasi VPS env, backup/restore dan preflight duplikat oleh operator sebelum rollout migration.
3. Optimasi Docker runtime/photo proxy dan hardening login/headers tetap rekomendasi lanjutan, tidak diikutkan batch ini.

## Browser functional QC — 2026-10-09

Task space **Affiliate-QC** (id 1), Chromium Ego Browser, localhost:3000. Semua tab agent ditutup melalui `finish({keep:[]})`; receipt `closedSpace:true`, `closedManagedLabels:['p1']`, tanpa tab unmanaged.

- `/content`, `/api/contents`, `/api/workspace` merespons 200. Local migration 0040 berhasil pada start server (publikasi/queries berjalan tanpa migration error).
- Content dummy **012-S** tidak memiliki Unggahan TikTok. Pilih `livou.dummy`, simpan Account, isi/simpan draft komentar QC. Setelah reload, Threads tampil Waiting dan **Post → Manual** membuka dialog `Threads Manual Posting`. API readback membuktikan row Threads dan main stage **pending**, bukan completed palsu.
- Dialog manual meminta PIC; data lokal tidak memiliki anggota team aktif. Tidak menyimpan hasil publikasi palsu, tidak menambah staff atau memanggil Auto Post. Submit manual/login role nyata **belum diuji browser**.
- Content DataGrid: memilih **Asc** pada menu ID Content membuat `aria-sort=ascending` dan baris pertama **001-S**. Search **012-S** menyisakan satu baris. Native mouse drag resize mengubah kolom pertama **120 → 160 px**. Tidak ada horizontal page overflow pada viewport 1458×768.
- `/uploaded` API 200, 12 row tampil. `/brand-product` List merender table, tanpa page overflow/Next error overlay pada pengecekan DOM.
- Request duplikat berdasarkan Unggahan Threads existing ditolak **400** dengan pesan domain; count readback tetap **12 → 12**. Tidak ada Unggahan test tambahan.
- Data demo lokal **012-S berubah**: Account `livou.dummy`, draft komentar `QC lokal prepublish, tidak dikirim ke platform.`, dan satu row antrean Threads pending. Tidak menyentuh objek storage atau produksi; state QC dipertahankan, tidak dihapus diam-diam.
- Dua percobaan screenshot (`Page.captureScreenshot`, termasuk clip kecil) **timeout**. Tidak ada screenshot valid yang diklaim, dan visual pixel QC belum lengkap. Snapshot/DOM assertions tersedia; Safari dan pagination (tidak ada kontrol pagination pada data ini) tidak diklaim diuji.
- Pembacaan event akhir setelah navigasi Brand Product melaporkan 0 `exceptionThrown`/`loadingFailed`; ini bukan jaminan tidak ada error pada seluruh navigasi sebelumnya.

## Kesimpulan audit awal

Pada audit awal, build dan unit tests lulus, tetapi masih ditemukan defect antrean, fail-open produksi, advisories, dan lint errors. Audit menggunakan working tree laptop yang sudah memiliki perubahan besar belum di-commit; bukan audit konfigurasi VPS.

## Bukti verifikasi audit awal

| Pemeriksaan | Hasil |
|---|---|
| `pnpm test` | **81 files / 988 tests PASS**, dijalankan ulang setelah perbaikan docs |
| `pnpm exec tsc --noEmit` | **PASS** |
| `pnpm build` | **PASS** pada working tree sebelum doc edits; compile 12,5 s |
| `pnpm lint` | **FAIL: 2 errors, 84 warnings** |
| `pnpm audit --prod` | **46 advisories:** 4 critical, 16 high, 22 moderate, 4 low |
| `git diff --check` | **PASS** |
| Agent REST spec | 9 route agent cocok dengan 9 path OpenAPI, termasuk method |
| Auth API | Mutasi dashboard memiliki role gate; agent/MCP memiliki bearer gate; bootstrap memiliki token gate |
| Browser QC / Lighthouse / load test | **Belum dilakukan**; tidak ada server app lokal yang berjalan saat pengecekan |
| Env / backup / headers VPS | **Belum diperiksa** |

Tests yang lulus bukan bukti semua alur benar: `tests/queue-build.test.ts:109` masih secara eksplisit mengharapkan penolakan Content tanpa TikTok, yaitu aturan lama yang bertentangan dengan Workspace sekarang.

## Prioritas sebelum publish

### 1. P1 — Antrean masih membutuhkan TikTok meskipun UI menyatakan platform mandiri

**Lokasi:** `lib/queue-build.ts:36-49`, `lib/api-auto-schedule.ts:776-795`, `app/api/auto-schedule/ensure-row/route.ts:40-51`.

**Skenario:** Content memiliki Akun Konten dan akun Threads/Facebook yang cocok, tetapi belum memiliki Unggahan TikTok. `buildCandidatesForContent()` mengembalikan daftar kosong. `ensureQueueRowForPlatform()` berhenti sebelum membaca baris antrean yang mungkin sudah ada. Endpoint mengembalikan pesan akun tidak ditemukan meskipun akun tujuan tersedia.

**Dampak:** Post/Manual dan pembentukan antrean platform tujuan gagal dengan alasan yang menyesatkan. Glossary/UI menyatakan TikTok bukan prasyarat, tetapi backend mempertahankan gate lama.

**Perbaikan:** gunakan Akun Konten sebagai identitas kandidat tanpa mewajibkan publikasi TikTok; pertahankan publikasi TikTok sebagai data opsional. Perbarui regression tests untuk Content tanpa TikTok, akun tujuan tersedia/tidak tersedia, akun arsip, dan baris antrean existing. Jangan sekadar mengubah glossary supaya mengikuti defect.

### 2. P1 — Produksi fail-open bila session secret tidak diisi

**Lokasi:** `proxy.ts:35-37`, `lib/dashboard-auth.ts:17-25`, `lib/api-auth-middleware.ts:115-119`.

Tanpa `SESSION_SECRET` maupun fallback yang efektif, proxy melewatkan request dan role gate memberikan synthetic admin. Tidak ada pembatasan perilaku tersebut hanya untuk development.

**Dampak:** salah konfigurasi produksi membuka akses baca/tulis dashboard. Ini kelemahan kode yang terverifikasi, **bukan bukti VPS saat ini terbuka**.

**Perbaikan:** fail-closed di produksi dengan error konfigurasi yang jelas; pertahankan mode terbuka hanya untuk dev. Sinkronkan resolver secret di node dan proxy. Uji missing secret, fallback, secret kosong, token valid/invalid, dan bootstrap.

### 3. P1 — Produksi dapat menggunakan PGlite bila DATABASE_URL hilang

**Lokasi:** `db/index.ts:25-45`.

Tanpa `DATABASE_URL`, kode membuka PGlite tanpa memeriksa `NODE_ENV`. Di container tanpa volume, data lokal tidak persisten lintas penggantian container.

**Perbaikan:** runtime produksi menolak start/akses DB bila URL kosong; development tetap PGlite. Jangan menginisialisasi DB saat build. Konfigurasi VPS harus diverifikasi terpisah.

### 4. P1 — Aturan satu Content × platform tidak dijamin database

**Lokasi:** `lib/api-unggahan.ts:553-577`, `db/schema.ts:432-498`, `app/api/unggahan/route.ts:94-115`.

`createUnggahan()` menjalankan SELECT untuk mendeteksi duplikat, lalu INSERT. Tidak ada unique constraint pada pasangan Content/platform di schema maupun migration; jalur POST tidak membungkus keduanya dalam transaksi.

**Skenario:** dua request konkuren melihat pasangan belum ada lalu memasukkan dua baris. Ini race yang terlihat dari kode, belum direproduksi dengan load test.

**Perbaikan:** audit duplikat existing secara read-only, backup produksi, lalu unique constraint pasangan tersebut dan pemetaan konflik ke error domain. Perubahan migration harus diuji lokal dan ditinjau sebelum deploy; jangan hapus duplikat produksi secara otomatis.

### 5. P1 — Dependency advisories perlu dituntaskan

**Lokasi:** `package.json:25,38,47,65`, `pnpm-lock.yaml`.

Registry audit melaporkan Next.js 16.3.2 dengan advisories critical/high dan patch terbaru yang dirujuk advisories di hasil audit adalah **>=16.3.8**. MCP SDK 1.30.0 memiliki advisory OAuth-client dengan patch **>=1.31.0**. Dependency transitif termasuk sharp, fast-uri, qs, Hono, proxy-addr, source-map-js, dan dependency CLI shadcn.

**Applicability:** advisory Windows tidak sesuai target Linux Docker; aplikasi tidak mengimpor `next/og`, dan MCP digunakan sebagai server, bukan otomatis sebagai OAuth client. Image Optimization memiliki endpoint bawaan sehingga ketiadaan JSX `next/image` saja bukan bukti endpoint tidak dapat digunakan. Severity registry bukan bukti semua jalur vulnerable aktif.

**Perbaikan:** patch Next dan eslint-config-next secara selaras; evaluasi SDK dan lockfile transitif; pindahkan CLI shadcn ke devDependencies bila tidak dipakai runtime. Jalankan audit, build, tests, dan browser QC setelah perubahan. Tidak memakai `audit fix --force`.

Referensi:
- AVIF Image Optimization: https://github.com/advisories/GHSA-2xp9-vwfh-vxw4
- Image Optimization SSRF: https://github.com/advisories/GHSA-cjq9-62q9-8jv4
- MCP OAuth client: https://github.com/advisories/GHSA-6qxp-vccf-f47h

### 6. P1 — Lint release masih gagal

**Lokasi:** `components/reui/data-grid/data-grid.tsx:988,990`.

Dua error `react-hooks/use-memo` berasal dari `JSON.stringify(...)` dalam dependency array. File registry yang disalin adalah bagian kode project dan tetap harus ditinjau; label vendor tidak menghapus error.

**Perbaikan:** stabilkan nilai dependency sebelum memo atau sesuaikan pola memo tanpa mengubah kontrak DataGrid. Hindari mematikan lint seluruh folder. Verifikasi sorting/filter/pagination/column sizing lewat browser.

### 7. Keputusan release — Lisensi font harus dipastikan

**Lokasi:** `app/layout.tsx:8-10`.

Komentar menyatakan ABC Diatype diambil tanpa lisensi dan melarang publikasi public/commercial tanpa lisensi Dinamo. Audit belum memastikan apakah lisensi sudah dibeli sejak komentar ditulis.

**Tindakan:** konfirmasi status lisensi. Jika belum ada, pilih membeli lisensi atau mengganti font berlisensi sesuai sebelum publish. Jangan menganggap komentar sebagai bukti lisensi saat ini, dan jangan mengganti identitas visual diam-diam.

## Optimasi bernilai tinggi

### 8. P1 — Modul server ikut jalur import client

**Jalur runtime yang diverifikasi:**

`content-view-switcher.tsx → content-album-view.tsx → workspace.tsx → tiktok-backfill-dialog.tsx → lib/auto-schedule.ts → lib/automate-tools/registry.ts → credentials.ts → crypto.ts`.

`lib/auto-schedule.ts:3,70` mengevaluasi kapabilitas registry pada module scope. Registry mengimpor adapter PostNify dan credential resolver.

Chunk produksi `41u5tcpoqwe2l.js` berukuran **445.609 bytes raw / 132.960 bytes gzip** dan berisi marker `scryptSync`, `createCipheriv` atau `createDecipheriv`. Angka tersebut ukuran seluruh chunk, bukan atribusi ukuran khusus crypto. Import `db/index.ts` yang ditemukan agent sebelumnya ternyata type-only pada jalur ini; tidak dianggap kode DB runtime di client.

**Perbaikan:** pisahkan metadata kapabilitas provider yang aman untuk client dari factory client/credential resolver server; gunakan metadata yang sama sebagai sumber kebenaran. Tambahkan boundary `server-only` pada entry yang benar-benar server. Bandingkan chunks sebelum/sesudah. Tidak ada bukti nilai secret bocor dalam bundle dari audit ini.

### 9. P1 — N+1 saat rebuild dan pembacaan Workspace

**Lokasi:** `lib/queue-build.ts:90-95`, `lib/workspace-server.ts:93-99`, `lib/publication-stages.ts:94-111`.

- Rebuild membaca semua ID Content lalu memanggil helper per Content: sekitar **2 SELECT/Content** yang tidak eligible dan sampai **6 SELECT/Content** yang eligible, selain query rebuild lain.
- Workspace memanggil `ensureStages()` secara berurutan untuk tiap row. Row existing menjalankan **dua SELECT/row**, lalu masih ada SELECT stages batch. Missing stages menambah INSERT. Untuk 300 row existing, itu 600 SELECT yang dapat dihindari.

**Perbaikan:** batch load kandidat dan stages; lakukan insert hanya untuk stages yang benar-benar missing; jaga kompatibilitas legacy dan idempotensi konkuren. Buat test query-count agar jumlah query tetap konstan terhadap jumlah Content/row, bukan sekadar menjadikan semua query konkuren.

### 10. P2 — Availability memasukkan akun yang sudah diarsip

**Lokasi:** `lib/workspace-server.ts:19-23,81-87`.

`listRegistryAccounts()` tidak memfilter `archivedAt` meskipun komentarnya menyatakan LIVE-only. Availability dapat menjawab akun tersedia karena hanya akun arsip yang cocok, sedangkan queue builder memfilter akun tersebut.

**Perbaikan:** filter akun aktif/non-arsip saat membaca registry untuk availability, sambil tetap mempertahankan akun historis pada riwayat Unggahan. Uji kasus hanya akun arsip yang cocok.

### 11. P2 — Proxy foto dan thumbnail masih menggunakan ukuran asli

**Lokasi:** `lib/r2.ts:64-76`, `app/photos/[filename]/route.ts:59`, `components/gallery-grid.tsx:211-216`.

Foto dibuffer seluruhnya, lalu `.slice()` menyalin data sebelum response. Thumbnail galeri menggunakan URL foto asli. Lazy loading dan decoding async sudah ada; CSS aspect ratio juga mengurangi risiko layout shift. Video sudah menggunakan streaming dan Range.

**Perbaikan:** stream foto tanpa salinan penuh bila kompatibel; pertimbangkan thumbnail turunan/optimized image path setelah menambal dependency image processing. Ukur byte transfer dan memory concurrency sebelum memilih ukuran thumbnail. S3 client juga dibuat ulang per operasi; reuse client dapat dievaluasi setelah pengukuran.

### 12. P2 — Docker runtime membawa devDependencies

**Lokasi:** `Dockerfile:13-15,27`.

Komentar menyatakan produksi-only, tetapi `deps` menjalankan install penuh dan runtime menyalin node_modules yang sama. Ini membawa compiler, lint, test tooling, dan CLI ke runtime.

**Perbaikan:** stage dependencies produksi terpisah atau output standalone yang diuji bersama migrasi/native package assets. `.dockerignore` belum ada; build lokal berpotensi mengirim env/cache/data ke build context. Deploy GitHub clone tidak otomatis membawa file gitignored laptop. Tambahkan ignore rules sebelum memakai Docker build dari laptop.

## Hardening lanjutan (bukan temuan exploit yang terbukti)

- Login hanya memberi delay 300 ms per kegagalan (`app/api/auth/login/route.ts:9-10,26-30`), bukan rate limit terhadap request paralel. Tambahkan pembatasan di app atau reverse proxy setelah menentukan deployment/IP trust.
- Security headers tidak didefinisikan di `next.config.ts`; headers reverse proxy produksi belum diperiksa. Evaluasi CSP, frame-ancestors, nosniff dan referrer-policy tanpa mengganggu upload/presigned URL.
- GET signature-only tetap menerima token anggota yang diarsipkan sampai expiry, sementara mutasi memeriksa role/status fresh. Ini desain existing yang harus dipahami bila organisasi membutuhkan immediate read revocation.
- Font mono saat ini menggunakan file Diatype sans (`app/layout.tsx:19-23`); ini masalah tampilan, bukan blocker keamanan.
- Foto public proxy adalah keputusan produk untuk URL publik agent, bukan otomatis auth hole. Filename traversal memiliki guard. Kaji privacy sesuai jenis aset yang disimpan.

## Dokumentasi yang diperbaiki

- `CONTEXT.md`: Tag, Metode Creation, penghapusan Isi TikTok/Quick Report, badge keranjang, typo tabel, penggunaan istilah Automate Tools, penjelasan alur publikasi dan kompatibilitas label Akun Sosmed.
- `CLAUDE.md`: Next 16/proxy, inventaris UI/ReUI, shell tanpa header, pipeline publikasi, registry akses halaman, scope REST/MCP, env dan caution rotasi encryption key. Gate TikTok yang masih stale dicatat sebagai defect, bukan disamarkan.
- `.claude/CLAUDE.md`: URL QC `/brand-product`, selector Drawer yang benar, checklist tanpa asumsi ukuran sheet lama, edit inline dengan tombol Simpan (bukan EditProductDialog yang sudah tidak ada).
- `.env.example`: bucket dev terpisah, komentar Automate Tools/Workspace, sumber kunci DB/env, server otorisasi device-grant.
- `docs/deploy-openship.md`: `SESSION_SECRET` wajib dan server otorisasi PostNify.
- ADR-0022/0032: catatan status superseded, mempertahankan rekaman sejarah tanpa membiarkannya terbaca sebagai kondisi terkini.

## Batas audit dan koreksi atas temuan awal

- Ukuran `.next` 4,4 GB mencakup dev/cache; bukan ukuran client bundle atau image production.
- `data/pg.corrupt-*` adalah backup forensik, bukan regenerable cache. Tidak dihapus.
- Env lokal tidak membuktikan produksi memakai secret yang sama atau tidak memiliki DATABASE_URL. Tidak menyimpulkan secret compromised hanya karena tersedia lokal, dan tidak merotasi `CREDENTIALS_SECRET` tanpa migrasi ciphertext.
- Nama internal `engine_*`/`listEngines` tidak perlu di-rename untuk publish. Sisa copy UI "mesin" adalah konsistensi istilah, bukan otomatis bug P1.
- Ketiadaan OG tags/viewport export bukan blocker dashboard. `noindex` dapat ditambahkan bila diperlukan, tetapi bukan access control.
- Semua klaim waktu respon/LCP/memory load tetap belum terukur. Audit browser dan produksi-like diperlukan setelah perbaikan runtime.

## Urutan implementasi yang disarankan

1. Patch dependency release, fail-closed produksi, dan lint errors.
2. Regression test lalu perbaiki gate TikTok serta availability akun arsip.
3. Unique constraint Unggahan, dengan pemeriksaan duplikat dan backup sebelum migration.
4. Pisahkan client metadata/server factories; batch query kandidat/stages.
5. Optimalkan Docker dan jalur foto setelah baseline byte/memory diukur.
6. Jalankan build/tests/lint/audit lagi, browser QC Chrome dan Safari, lalu verifikasi env, backup/restore, serta smoke test di deployment produksi-like.

Push/deploy tetap menunggu permintaan user. Tidak ada operasi terhadap data produksi yang disetujui oleh audit ini.
