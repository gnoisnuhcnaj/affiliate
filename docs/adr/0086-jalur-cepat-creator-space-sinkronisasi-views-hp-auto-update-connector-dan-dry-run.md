# ADR-0086: Jalur Cepat Creator Space ke Siap Jadwal, Auto-Sync Views dari HP, Auto-Update Windows Connector, & Mesin Kalibrasi Dry-Run

Tanggal: 2026-12-05
Status: diterima (memperluas [ADR-0083](0083-kalibrasi-format-mobile-mcp-dan-planner-mingguan-multi-hp.md), [ADR-0084](0084-plug-and-play-otomatis-windows-connector.md), dan [ADR-0085](0085-indikator-matang-organik-batch-keranjang-tiktok-dan-komentar-otomatis-hp.md))

## Konteks

Setelah rilis indikator **Matang Organik** & **Komentar Sendiri HP** ([ADR-0085](0085-indikator-matang-organik-batch-keranjang-tiktok-dan-komentar-otomatis-hp.md)) live di produksi, empat kebutuhan operasional lanjutan diidentifikasi untuk menutup celah otomatisasi end-to-end:

1. **Jalur Cepat `Creator Space → Siap Jadwal`:** Setelah kiriman Creator berstatus `Approve` didaftarkan ke Library (`Add to Library`), admin sebelumnya tetap harus membuka halaman `/content`, memilih `Akun Konten`, dan menyiapkan caption sebelum Content berstatus `ready` pada **Planner Mingguan Multi-HP**.
2. **Auto-Sync Views & Metrik dari HP:** Klasifikasi **Matang Organik (`views ≥ 1.000`)** bergantung pada pembaruan `unggahans.latest_metrics`. Tanpa pembacaan otomatis dari HP saat idle, video viral sebelum `H+3` tidak otomatis naik menjadi `Matang · Views Naik`.
3. **Auto-Update Windows Connector Otomatis:** Setiap perubahan driver/selector HP pada `connector/**` atau `apps/device-connector/main.mjs` sebelumnya memerlukan unduh & pasang manual file installer `.exe` `115 MB` di PC kantor, meskipun bundel internal (`dist-native-control/main.cjs`) berukuran `~230 KB` dan berjalan unpacked (`asar: false`).
4. **Kalibrasi Layar Dry-Run Non-Destruktif:** Diperlukan mekanisme inspeksi layar aplikasi nyata (`TikTok`, `Shopee`, `Instagram`, `Facebook`) yang terstruktur untuk memeriksa paket terpasang, status login, kesesuaian handle akun, dan kecocokan seluruh peran selector tanpa pernah menekan tombol *Terbitkan*, *Simpan*, atau *Kirim*.

## Keputusan

1. **Jalur Cepat `Creator Space → Siap Jadwal` (`lib/creator-space-content-import.ts`, `app/api/creator-space/review/[id]/register-content/route.ts`, `app/api/options/route.ts`, `app/api/contents/route.ts`, `components/content-upload-sheet.tsx`):**
   - `registerCreatorSpaceContent` dan `POST /api/contents` menerima field opsional `accountUsername`, `caption`, dan `preparePublication`.
   - Bila `accountUsername` dipilih, server memverifikasi keberadaan akun aktif non-arsip, menulis `contents.accountUsername`, langsung menyiapkan `auto_schedule_publications` (dari `caption` pilihan operator atau render `caption_template` dengan fallback nama produk agar `captionReady = true`), lalu memanggil `buildQueueForContent` sehingga Content langsung tampil berstatus **Siap Jadwal** di `MobileWeeklyPlannerDialog`.
   - Dialog `NewContentSheet` menambahkan pemilih opsional **Akun Konten (Opsional · Langsung Siap Jadwal)** beserta pratinjau/editor **Caption Publikasi** otomatis dari template global (`GET /api/options?scope=content`).

2. **Auto-Sync Views & Metrik langsung dari HP (`connector/protocol/mobile-upload-jobs.ts`, `connector/core/mobile-platform-uploader.ts`, `connector/core/mobile-upload-scheduler.ts`, `lib/mobile-upload-runner.ts`, `app/api/auto-schedule/tiktok-cart/route.ts`, `components/tiktok-cart-schedule-sheet.tsx`):**
   - `POST /api/internal-mobile-upload/jobs` menambahkan dua aksi terautentikasi bridge: `poll_due_metrics_sync` dan `complete_metrics_sync`.
   - Server hanya mengalokasikan maksimal 3 unggahan (`tiktok`/`instagram`) per HP yang benar-benar idle (`activeJobId IS NULL`, layar tidak terkunci, baterai `≥ 20%`, dan tidak ada jadwal upload/komentar/keranjang dalam rentang `[-5m, +10m]`), memprioritaskan: (0) antrean `refreshStatus = 'queued'`, (1) video TikTok organik belum berkeranjang `< 14 hari` yang belum diukur `> 2 jam`, dan (2) unggahan `< 7 hari` yang belum diukur `> 6 jam`.
   - `createDefaultMobileMetricsReader` bersifat 100% read-only (`mobile_open_url` + `mobile_list_elements_on_screen` + fallback grid profil `@username` untuk *views* TikTok + reset `HOME`), mengekstrak format angka kompak Indonesia/Inggris (`parseCompactMetricCount`: `1,2rb`, `1.2K`, `2,5jt`, `1.234`), lalu menyimpannya lewat `recordSnapshot(..., 'agent')` tanpa mengganggu kolom commerce (`sales`, `klikEtalase`, `revenue`).
   - `TikTokCartScheduleSheet` menambahkan tombol 1-klik **Sinkronkan Views HP** (`action: 'queue_metrics_sync'`).

3. **Auto-Update Windows Connector Otomatis (`scripts/build-connector-release-bundle.mjs`, `Dockerfile`, `lib/connector-auto-update-server.ts`, `app/api/internal-connector-update/route.ts`, `connector/core/connector-auto-updater.ts`, `apps/device-connector/main.mjs`):**
   - `Dockerfile` membangun bundel `connector-release/native-control/main.cjs` dan `release-manifest.json` (`bundleSha256`, `bundleBytes`, `mobileMcpVersion`, `mobileMcpEntrySha256`) saat build image web produksi tanpa mengunduh Electron di Linux.
   - `GET /api/internal-connector-update` (`?mode=meta|bundle|installer`) dikecualikan secara *exact-path* dari cookie gate dashboard di `proxy.ts` dan diautentikasi ketat dengan kredensial bridge `Bearer wbridge_...` di `handleInternalConnectorUpdateRequest`.
   - Hanya pada build internal (`nativeControlMode && app.isPackaged`, tidak pernah aktif pada build customer status-only), Windows Connector memeriksa pembaruan secara berkala (45 detik pasca-start, lalu tiap 10 menit) serta lewat menu tray **Periksa Pembaruan Connector**.
   - Penerapan pembaruan bersifat *fail-closed*: mencocokkan `mobileMcpVersion` & `mobileMcpEntrySha256` lokal, memeriksa cooldown anti-loop, memastikan perangkat 100% idle (tanpa job aktif maupun `native-host.lock`), memverifikasi ukuran & SHA-256 penuh bundel unduhan, membuat cadangan `main.cjs.bak`, menukar `main.cjs` secara atomik, lalu menjalankan `app.relaunch(); app.exit(0)`.

4. **Mesin Kalibrasi Dry-Run Non-Destruktif (`connector/core/mobile-platform-uploader.ts`):**
   - `runPlatformDryRunCalibration` memeriksa aplikasi terpasang, dinding login, kecocokan handle akun, peran selector upload/keranjang/komentar, serta pembacaan metrik sampel di layar HP secara non-destruktif lalu kembali ke `HOME`.
   - Kalibrasi layar nyata pada Samsung Galaxy S22 (`SM-S901E`, Android 16) menambahkan `detectScreenLocked` (Samsung AOD/Keyguard → fail-fast `device_screen_locked`), prioritas `view_entrance_text` (`"penayangan"`) dan pengecualian banner promosi TikTok (`"Belanjakan ... raih ... tayangan"`), ekstraksi `"kali dibagikan"`, deteksi handle terobfuskasi (`:id/taw`) & switcher (`:id/teq`, `"Buka pengalih profil"`), pemilahan tab `Buat`/`Profil` (`:id/osa`, `:id/osg`, `"Buka profil"`) dari avatar kreator lain/`Buat Story`, tile grid `:id/cover`, serta shortcut galeri Facebook `"foto atau video"`.

## Konsekuensi

- Tidak ada migrasi skema database baru.
- Setelah satu kali pemasangan installer `.exe` terakhir pada PC kantor yang memuat fitur ini, seluruh perbaikan selector dan logika konektor berikutnya otomatis terdistribusi begitu image web baru dideploy ke OpenShip.
- Build customer (`CUSTOMER_STATUS_BUILD = true`) tetap terisolasi 100% sebagai aplikasi status-only tanpa kontrol agent, auto-upload, maupun auto-update internal.
