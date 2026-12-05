# ADR-0078: Scheduler & Eksekusi Multi-HP Paralel (Serial per HP) via Mobile MCP

Tanggal: 2026-12-05
Status: diterima (Fase 4)

## Konteks

Setelah pemetaan **Slot Akun Perangkat** ([ADR-0075](0075-slot-akun-konten-per-perangkat.md)), penjadwalan Mobile MCP beserta kalender **Jam Sibuk HP** ([ADR-0076](0076-penjadwalan-mobile-mcp-dan-kalender-slot-hp.md)), dan transfer media Cloudflare R2 ke `/sdcard/DCIM/LivouUpload/<jobId>/` ([ADR-0077](0077-transfer-media-r2-ke-galeri-hp.md)), dibutuhkan runner otomatis tanpa browser terbuka agar satu PC Windows dapat mengeksekusi jadwal unggahan untuk 2–5+ HP Android secara paralel lintas HP sambil menjaga eksekusi tetap **serial per HP**.

## Keputusan

1. **Kontrak Job & State Lease Server (`POST /api/internal-mobile-upload/jobs`, `lib/mobile-upload-runner.ts`):**
   - Pengecualian di `proxy.ts` hanya berlaku untuk path eksak `/api/internal-mobile-upload/jobs` (bukan subpath).
   - Autentikasi memakai `Authorization: Bearer wbridge_<bridgeId>_<secret>` yang diverifikasi melalui `authenticateMobileUploadBridge`.
   - Tiga aksi didukung: `poll_due_jobs`, `checkpoint_job` (`phase: 'publishing' | 'renew'`), dan `complete_job` (`outcome: 'published' | 'failed' | 'uncertain'`).
   - Klaim job per perangkat berjalan di dalam transaksi ber-advisory lock (`bridge-credential:<bridgeId>` + `device:<workspaceId>:<deviceId>`) yang memastikan maksimal **satu** job aktif pada `workspace_devices.active_job_id` (`mobile_upload:<stageId>`), menaikkan `workspace_devices.fence` secara monoton, menetapkan `lease_expires_at` (`MOBILE_UPLOAD_LEASE_MS = 180_000`), dan menyimpan `execution` (`state: 'claimed' | 'running'`, `claimHash`, `fence`, `leaseExpiresAt`) di `auto_schedule_stages.submission_snapshot`.
   - Saat `poll_due_jobs` mendeteksi lease `mobile_upload:` melewati batas waktu + grace (`MOBILE_UPLOAD_LEASE_GRACE_MS = 30_000`), server otomatis memulihkan perangkat: job yang masih `claimed` (belum menyentuh UI aplikasi) ditandai `failed` (aman dijadwalkan ulang), sedangkan job yang sudah `running` ditandai `unknown` (wajib dicek manual, tidak pernah auto-retry), lalu `active_job_id` dibebaskan. Klaim lama dengan `fence` usang ditolak dengan HTTP `409`.
   - Pada `complete_job` dengan `outcome: 'published'`, server membuat atau memperbarui baris `unggahans` secara idempoten (`method = 'auto'`, `providerId = 'mobile-mcp'`, `providerAccountId = deviceId`), menyalin relasi produk (`unggahan_products`), memperbarui status antrean, dan melepaskan `active_job_id`.
2. **Serialisasi Transport `NativeMobileMcp` & Batas Keamanan `publishTapped` (`connector/core/mobile-platform-uploader.ts`):**
   - Karena satu proses stdio `NativeMobileMcp` menolak panggilan tumpang tindih (`if (this.busy) throw`), seluruh RPC Mobile MCP dibungkus melalui mutex FIFO `createSerializedMobileToolTransport` yang otomatis menyuntikkan parameter `device: serial`. Dengan demikian, 2–5 worker HP tetap mengunduh media R2, menjalankan `adb push`, menunggu transisi UI, dan membersihkan galeri secara paralel tanpa tabrakan transport.
   - `createDefaultMobileMcpUploadDriver` memeriksa paket aplikasi terpasang (termasuk varian TikTok Indonesia `com.ss.android.ugc.trill` dan global `com.zhiliaoapp.musically`, `com.instagram.android`, `com.facebook.katana`/`com.facebook.lite`, serta `com.shopee.id`), menyalin caption ke clipboard, memeriksa login/akun, lalu menjaga batas `publishTapped`: kegagalan sebelum menekan tombol terbitkan menghasilkan `failed`, sedangkan error/ketidakpastian setelah tombol terbitkan tersentuh selalu menghasilkan `uncertain` (`unknown`).
3. **Scheduler Paralel Multi-HP & Integrasi Tray Windows Connector (`connector/core/mobile-upload-scheduler.ts`, `apps/device-connector/main.mjs`):**
   - `createWorkspaceInventoryClient` diperluas dengan `heartbeatDevices` agar seluruh HP Android yang tercolok pada satu PC Windows (maksimal 32 serial) dilaporkan sekaligus ke dashboard.
   - `createMultiDeviceUploadScheduler` menyimpan peta `inFlightBySerial`: setiap tick hanya mem-poll serial online yang sedang idle, menjalankan `executeClaimedJob` secara paralel lintas HP (staging media Fase 3 → `checkpoint_job(publishing)` + pembaruan lease berkala → `uploadDriver` → `complete_job`), dan selalu memanggil `staged.cleanup()` di blok `finally`.
   - Menu tray internal Windows Connector (`apps/device-connector/main.mjs`) menyediakan tombol eksplisit **Aktifkan Auto Upload Terjadwal** / **Matikan Auto Upload Terjadwal** yang memerlukan konfirmasi lokal operator dan tidak pernah menyala otomatis pada `whenReady` maupun build status pelanggan.

## Konsekuensi

- Satu PC Windows kini dapat mengeksekusi jadwal unggahan di 2–5+ HP secara bersamaan sambil menjamin satu HP tidak pernah menjalankan dua job sekaligus.
- Fase 5 (notifikasi error di dashboard + penyimpanan screenshot kegagalan HP) dapat memperluas `complete_job` dan membaca status `failed` / `unknown` beserta `publication_attempts` dan `submissionSnapshot.lastFailureScreenshotKey`.
