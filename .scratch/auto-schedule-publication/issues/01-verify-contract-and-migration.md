# 01 — Verifikasi kontrak provider dan putuskan migrasi aman

**What to build:** baseline yang membuat executor dapat membuktikan kedua tahap benar-benar didukung, tanpa menebak API atau merusak riwayat.
**Blocked by:** None — tetapi execution seluruh paket PAUSED sampai user mengizinkan.
**Status:** resolved (2026-12-24)
**Type:** research / safety gate

## Read first

Spec, technical contract bagian gates, component reference, code map; ADR mesin publikasi dan pembentukan antrean. Jangan ulangi interview keputusan Q1–Q19.

## Deliverable

Tulis `provider-contract-findings.md` dengan sumber resmi, tanggal, contoh payload/response tersanitasi, dan tabel observed/documented/unknown. Periksa main media single photo/carousel/reel, comment parent ID, permalink, actual published timestamp, integration identity/platform, pagination/state/rate limit/idempotency, webhook/polling reliability. Kode client saat ini belum mendefinisikan comment method; platform support tidak membuktikan wrapper API support.

Pilih mekanisme durable main→comment yang didukung deployment setelah membaca docs: provider-native chain hanya bila dapat melaporkan setiap tahap; jika tidak, runner persisten dengan claim/recovery yang benar. Jangan browser-only polling, fire-and-forget handler, cron in-memory Claude session, atau mengarang REST endpoint.

## Keputusan kecil yang masih wajib diminta

1. Shared links memakai affiliate Shopee (proposal), bukan otomatis kedua commerce platforms.
2. Complete affiliate snapshot menjadi prasyarat first-lock termasuk Shopee/manual jika target komentar ada, agar lock tidak membekukan missing links selamanya.
3. Kebijakan caption berbeda/old completed/inflight. Usulan aman: tandai review, preserve history, tidak auto-komentar ke history. Pilih cara resolusi bersama user, jangan mengubah copy lama diam-diam.
4. Bila provider tidak menyediakan timestamp/permalink/idempotency memadai, laporkan blocker + opsi, jangan menurunkan requirement diam-diam.

## Acceptance criteria

- [ ] Setiap capability memiliki evidence atau explicit unknown; tanpa secret/PII.
- [ ] Parent-comment semantics dan URL/time shapes dibuktikan untuk Threads DAN Facebook.
- [ ] Media bukan sekadar string caption; semua jenis Content punya supported/blocked outcome jelas.
- [ ] Unknown network outcome memiliki strategi reconciliation yang tidak memposting ulang.
- [ ] Deployment durable runner dijelaskan beserta lifecycle/recovery/auth; perubahan operasional minta persetujuan tersendiri.
- [ ] Empat gate keputusan di atas resolved atau ditandai blocked dengan pertanyaan spesifik.
- [ ] Spec/contract diperbarui hanya pada proposal yang diselesaikan; jangan menulis seolah user menyetujui hal lain.
- [ ] Tidak ada posting nyata atau mutasi produksi dalam tiket riset.

## Verification

Read-only official docs/API metadata bila diotorisasi. Contract fixtures synthetic, bukan claim bahwa API sudah dipanggil. Test posting nyata harus user-authorized dan akun uji terpisah; tidak diperlukan untuk mengarang evidence. Jika gate belum selesai, tiket dependent tetap blocked.

## Handoff

Ringkas source URLs, approved decisions, unresolved limits, contoh fixtures dan nama adapter methods yang benar. Tidak boleh sekadar “Postnify mendukung comment”.

## Comments

- 2026-12-24: kontrak provider tercatat di ADR-0021, 0038, 0039. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
