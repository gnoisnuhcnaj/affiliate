# ADR-0085: Indikator Matang Organik & Batch Jadwal Keranjang TikTok serta Otomasi Komentar Sendiri di Facebook & Instagram via HP

Tanggal: 2026-12-05
Status: diterima (memperluas [ADR-0080](0080-upload-tiktok-organik-review-kesiapan-dan-antrean-keranjang-tertunda.md), [ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md), dan [ADR-0083](0083-kalibrasi-format-mobile-mcp-dan-planner-mingguan-multi-hp.md))

## Konteks

Setelah fondasi antrean pasang keranjang TikTok ([ADR-0080](0080-upload-tiktok-organik-review-kesiapan-dan-antrean-keranjang-tertunda.md)) dan eksekusi multi-HP ([ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md)) live, dua gesekan operasional utama masih tersisa:

1. **Pemilahan & Penjadwalan Masal Keranjang TikTok:** Operator masih harus memeriksa umur tayang dan performa `views` secara manual lalu menjadwalkan pasang keranjang satu video demi satu video di `TikTokCartScheduleSheet`.
2. **Komentar Sendiri (Link Affiliate) di Facebook & Instagram:** Mobile MCP baru mengotomatiskan **Postingan Utama**, sehingga komentar pertama berisi link affiliate Shopee pada Facebook dan Instagram masih harus ditempel manual setelah HP selesai mengunggah.

## Keputusan

1. **Indikator "Matang Organik" & 1-Klik Batch Schedule Keranjang TikTok (`lib/tiktok-cart-scheduling-shared.ts`, `lib/tiktok-cart-scheduling.ts`, `/api/auto-schedule/tiktok-cart`, `components/tiktok-cart-schedule-sheet.tsx`):**
   - Setiap unggahan TikTok belum berkeranjang dievaluasi melalui fungsi murni `evaluateTikTokOrganicMaturity` berdasarkan umur tayang dan `views` terbaru (`unggahans.latest_metrics`):
     - **Matang Organik (`mature`):** `daysSinceUpload >= 3` (`H+3`) **atau** `views >= 1.000`.
     - **Masih Dipanasin (`warming`):** belum mencapai keduanya (menampilkan sisa hari tunggu `daysUntilMature`).
   - `POST /api/auto-schedule/tiktok-cart` menambahkan aksi `batch_schedule` (`batchScheduleTikTokCartJobs`, maksimal 50 video per batch) yang mengurutkan video paling matang/lama terlebih dahulu dan membagi jadwal ke slot kosong terdekat per HP menggunakan advisory lock dan aturan blok 1 jam lintas akun yang sama dengan jadwal tunggal.
   - `TikTokCartScheduleSheet` menambahkan filter cepat (**Semua**, **Matang Organik**, **Dipanasin**), multi-select `Checkbox`, tombol **Pilih Matang Organik**, dan **Jadwalkan Batch**.

2. **Otomasi Komentar Sendiri (Link Affiliate) di Facebook & Instagram via HP (`connector/protocol/mobile-upload-jobs.ts`, `connector/core/mobile-platform-uploader.ts`, `lib/publication-dispatch.ts`, `lib/mobile-upload-runner.ts`):**
   - **Bundled Post + Self-Comment dalam Satu Sesi HP (`content_upload`):** Saat menjadwalkan unggahan Mobile MCP untuk `facebook` atau `instagram`, server menyusun teks komentar dari `composeCommentBlocks(draft.commentBlocks, links, draft.commentText)` dan menyertakannya pada `SubmissionSnapshot.reply` serta `ClaimedMobileUploadJob.commentText`. Setelah postingan utama terbit dan permalink diperoleh, driver HP langsung membuka postingan tersebut, mengetik teks komentar link affiliate, dan mengirimnya.
   - **Batas Keamanan Partial-Success:** Setelah postingan utama terkonfirmasi terbit, kegagalan atau ketidakpastian (`uncertain`) pada langkah komentar **tidak pernah** menggagalkan tahap `main` atau memicu unggah ulang video. `Unggahan` tetap dibuat dan tahap `main` tetap `completed`, sementara hasil komentar dikirim melalui `commentOutcome` (`posted | failed | uncertain` + opsional screenshot layar HP) untuk memperbarui tahap `comment`, `unggahans.comment_text`, `publication_attempts`, dan `mobile_device_execution_logs`.
   - **Penjadwalan & Retry Terpisah (`mobile_comment`):** `availabilityForRow` menandai Facebook Mobile MCP sebagai `supportedStages: 'main_and_comment'`. `dispatchQueueComment` (`POST /api/auto-schedule/auto-post` dengan `kind: 'comment'`), `smart-reschedule`, `cancel-schedule`, `resolve-unknown`, timeline jadwal HP, dan planner mingguan mendukung penjadwalan ulang **hanya** tahap `comment` tanpa menyentuh `main` maupun men-stage ulang media.
   - `stagesForPlatform('instagram')` tetap `['main']` agar Content Instagram tanpa komentar tidak terblokir, namun bila komentar otomatis Instagram berhasil dikirim, `unggahans.comment_text` dan baris tahap `comment` (`method: 'auto'`) tetap dicatat agar tampil di `/uploaded`.

## Konsekuensi

- Strategi organik TikTok kini punya pemisahan visual yang tegas antara video yang masih dipanaskan dan video yang sudah siap dikeranjangin secara batch.
- Unggahan Facebook dan Instagram via HP menyelesaikan Postingan Utama beserta Komentar Sendiri link affiliate dalam satu sesi tanpa langkah manual, sekaligus aman di-retry khusus tahap komentar jika terjadi kendala UI.
- Tidak diperlukan migrasi tabel database baru.
