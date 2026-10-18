# Buffer Recovery dan Insight — Verifikasi

## Hasil live yang terverifikasi

User mengizinkan satu test Content013 → Threads @janxcxs. createPost request timeout10s sebelum provider ID tercatat; aplikasi benar mencatat unknown/uncertain_dispatch, bukan retry. User mengonfirmasi posting sebenarnya sudah tayang. Tidak ada request publish kedua.

Query history scoped ke channel Buffer menemukan posting existing:
- Buffer post ID: `6acb5fbdbba9419ccb305724`
- Caption: `🧪 Racun! Produk 2 Foto ada di 🔥`
- Created: `2026-10-11T10:06:53.767Z`
- Sent: `2026-10-11T10:07:04.872Z`
- Media:1
- Permalink: https://www.threads.com/@janxcxs/post/DeWZ_jkFqQT

Sesudah restart/migration0042, user mengonfirmasi kandidat yang tepat dan mengizinkan pengaitan ke catatan lokal. POST recovery berhasil200; readback main completed dengan Buffer ID/permalink, tepat satu Unggahan method auto. Stage comment tetap pending. Tidak membuat komentar/post baru atau mengubah key/scope.

## Insight dari posting lama

Read-only Buffer API scoped ke @janxcxs berhasil200 dan data tersedia, bukan mock:

| Posting | Views | Reactions | Comments | Reposts | Quotes | Engagement rate |
|---|---:|---:|---:|---:|---:|---:|
| Day 7… (Buffer id `6acb1cb3c39aa99da9fe6bbc`) |208|1|4|0|0|2.4%|
| Liquid Glass… (Buffer id `6acb1cb3c39aa99da9fe6bc2`) |2988|48|2|7|0|1.91%|

metricsUpdatedAt masing-masing `2026-10-11T05:20:51.240Z` dan `.195Z` (~12.20 WIB). Nilai0 adalah nilai yang diberikan provider, bukan missing yang diisi0. Pengukuran ini membuktikan sample akun tersebut dapat dibaca; bukan jaminan semua platform/native posting/semua paket tercakup. Snapshot provider harian tidak dianggap realtime.

Tidak menyimpan metrics ke unggahan_metrics pada uji ini; endpoint hanya membaca provider.

## Perbaikan reliability

- Workspace payload queueId/expectedRevision sekarang sesuai endpoint (sebelumnya rowId mismatch).
- Unknown response HTTP202 + UI peringatan hasil belum pasti; bukan error400 yang menyiratkan retry aman.
- Mutation45s single attempt; read query15s dengan maksimal2attempt untuk transient pendek/cooldown bounded, tidak pernah retry mutation.
- Migration0042 additive nullable snapshot/waktu submitted. Snapshot caption/media/target/revision dicatat sebelum network dan tidak mengikuti draft yang diedit setelahnya.
- Updates network result memakai attempt token dan submitting status untuk menghindari late response menimpa recovery/manual correction.
- Query recovery pagination bounded3×20post, pinned channel/org/time; sinyal caption/media bukan bukti final. Explicit operator confirmation diperlukan, nol/multiple hasil tidak memposting ulang.
- ID hasil ditempel atomically dengan guard stale attempt/scope/duplicate binding; reuse atomic reconciliation, membuat satu Unggahan saja dan actual caption.
- Credential tidak dibaca ke browser/chat, tidak ditulis plaintext atau log. API Buffer calls setelah test publish semua query read-only.

## Validation

- Full suite terakhir **1.060 tests /101files PASS**.
- TypeScript PASS, lint0errors/81warnings, production buildPASS, diff-checkPASS.
- Regression DB test: existing post dapat dikaitkan dua kali idempotent dengan satu Unggahan, stale token ditolak, provider submit tidak pernah dipanggil recovery. Mock query retry tests membuktikan createPost tetap single attempt.
- API schema di docs verified: posts input sort (bukan orderBy), siblingfirst/after; media source field dapat berbeda/rehosted sehingga tidak dijadikan guarantee.
- Browser setelah restart: `/api/workspace`200, error SELECT0042 hilang; eventcapture script theme warning0 dan exception0 pada pemeriksaan. ThemeProvider tidak diubah. Ini bukan bukti warning tidak akan pernah terjadi pada semua kondisi.
- Dialog recovery screenshot `/tmp/affiliate-buffer-recovery-013.png` berhasil dan diperiksa; candidate dropdown/preview/link benar. User-confirmed recovery route menghasilkan readbackcompleted/1publication/commentpending.
- Affiliate-QC9 dan1 ditutup seluruh tabs agent, receiptclosedSpace true/unmanaged0.

## Batas dan operasional

Jaringan tidak dijamin bebas error. Tanpa provideridempotency contract yang didokumentasikan, tidak menjanjikan exactly-once jika operator sengaja membuat request berbeda. Tujuan pengaman: tidak retry mutation otomatis, state tidak salah mengklaim failed/published, dan accepted post bisa dipulihkan lewat verifikasi.

Content013 legacy tidak memiliki snapshot original; tidak di-backfill dengan draft current hasil tebakan. Operator memeriksa permalink/media sebelum recovery. Future attempt baru mempunyai snapshot.

Tidak ada worker/cron otomatis; Periksa status/recovery dipicu operator. Tidak ada analytics dashboard penuh, futuredateUI, komentar otomatis, commit/push/deploy, prodDBmutation atau perubahancredential dalam pekerjaan ini. Backup sebelum rollout migration wajib.
