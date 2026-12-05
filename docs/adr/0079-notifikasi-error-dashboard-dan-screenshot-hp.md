# ADR-0079: Notifikasi Error di Dashboard & Penyimpanan Screenshot Layar HP saat Gagal

Tanggal: 2026-12-05
Status: diterima (Fase 5)

## Konteks

Setelah **Fase 4** ([ADR-0078](0078-scheduler-eksekusi-multi-hp-paralel.md)) memungkinkan satu PC Windows mengeksekusi unggahan terjadwal lintas beberapa HP secara otomatis tanpa browser terbuka, operator memerlukan visibilitas langsung di dashboard ketika sebuah unggahan HP gagal (`failed`) atau belum pasti (`unknown`) — tanpa harus mengonfigurasi webhook eksternal (Telegram/Discord/email) terlebih dahulu — beserta bukti screenshot layar HP terakhir untuk mempercepat pengecekan dan perbaikan.

## Keputusan

1. **Tangkapan & Penyimpanan Screenshot Layar HP (`connector/core/mobile-platform-uploader.ts`, `lib/mobile-upload-runner.ts`):**
   - Saat driver Mobile MCP mendeteksi kegagalan perangkat (mis. belum login, akun tidak cocok, tombol tidak ditemukan) atau ketidakpastian pasca menekan tombol terbitkan (`uncertain`), Windows Connector mengambil screenshot best-effort melalui `mobile_take_screenshot` (`maxSize: 1280`, timeout independen 8 detik) dengan validasi magic bytes PNG/JPEG/WebP dan batas 5 MB.
   - `POST /api/internal-mobile-upload/jobs` (`action: 'complete_job'`) menerima field opsional `failureScreenshotBase64` dan `failureScreenshotMimeType` setelah kredensial bridge diverifikasi (batas payload JSON terautentikasi 8 MB).
   - Server memvalidasi ulang magic bytes dan batas ukuran **di luar transaksi DB** (agar I/O object storage tidak menahan advisory lock Postgres), menyimpan objek ke R2/S3 dengan kunci `agent/screenshots/<id>.<ext>` (`agentScreenshotObjectKey`), dan mencatatnya di `auto_schedule_stages.submission_snapshot.lastFailureScreenshotKey`. Saat percobaan ulang berikutnya berhasil (`published`), `lastFailureScreenshotKey` otomatis dikosongkan.
   - `lib/media-storage-audit.ts#readMediaInventory` ikut memindai `auto_schedule_stages.submission_snapshot.lastFailureScreenshotKey` agar audit storage mengenali screenshot kegagalan HP sama seperti `tasks.failure_screenshot`.
2. **Feed Alert Kegagalan & Enrichment Stage (`lib/mobile-upload-alerts.ts`, `GET /api/auto-schedule/failure-alerts`, `lib/publication-stages.ts`):**
   - `StageRecord` membawa `providerId`, `failureScreenshotKey`, `updatedAt`, `deviceId`, dan `deviceSlotNumber` langsung dari baris `auto_schedule_stages` yang sudah dibaca `listStages` (tanpa menambah satu pun query SQL pada `buildWorkspacePayload`).
   - `GET /api/auto-schedule/failure-alerts` (dilindungi izin View `/content`) mengembalikan seluruh stage aktif berstatus `failed` dan `unknown` beserta metadata HP, slot akun, pesan kegagalan, dan kunci screenshot.
3. **Notifikasi Real-Time, Badge, Filter Status Gagal, & Pratinjau Screenshot di Dashboard:**
   - `<MobileUploadFailureNotifications />` dipasang di `app/(app)/layout.tsx` (hanya aktif bagi staff human dengan akses View `/content`). Polling pertama menetapkan baseline untuk menyinkronkan badge tanpa membanjiri toast lama; kegagalan baru yang muncul sesudahnya memicu toast `sonner` real-time berisi logo platform, penyebab error, thumbnail screenshot HP, serta tombol **Buka Konten**, sekaligus memicu sinkronisasi Workspace yang sedang terbuka.
   - Halaman `/content` (`ContentViewSwitcher`) dan panel kiri `WorkspaceList` menampilkan badge jumlah **Gagal Upload** dan filter satu klik **Gagal / Perlu cek**.
   - Pada setiap tahap gagal atau `unknown` di `AutoSchedulePlatformRows`, tombol **Lihat screenshot** / **Detail error** membuka `<MobileFailureDetailDialog />` yang menampilkan penyebab, kode error, nama HP & slot, pratinjau screenshot layar HP via `/photos/agent/screenshots/...`, serta pintasan **Jadwalkan Ulang** khusus status `failed` (tidak ditampilkan untuk status `unknown` agar operator memeriksa HP lebih dulu).

## Konsekuensi

- Operator langsung mendapat peringatan kegagalan unggahan HP di dashboard tanpa konfigurasi SMTP/Telegram/Discord.
- Tidak diperlukan migrasi tabel database baru; seluruh metadata screenshot memanfaatkan `auto_schedule_stages.submission_snapshot` dan route `/photos/[...key]` yang sudah diaudit.
- Integrasi webhook eksternal (Telegram/Discord) tetap dapat ditambahkan di atas event `complete_job` yang sama bila nanti diperlukan.
