# ADR-0084: Plug-and-Play Otomatis & Co-Hosting Kontrol Agent + Auto Upload pada Windows Connector Internal

- **Status:** Diterima
- **Tanggal:** 2026-12-05
- **Mengubah sebagian:** ADR-0070, ADR-0074, ADR-0078
- **Diubah sebagian oleh:** [ADR-0103](0103-pulih-sendiri-setelah-perintah-hp-tidak-pasti.md) (kunci host tidak lagi menunggu operator)

## Konteks

Pada implementasi sebelumnya (`apps/device-connector/main.mjs`), PC Windows kantor yang menjalankan build internal mengalami dua hambatan operasional harian setiap kali komputer dinyalakan ulang atau kabel USB HP dicabut lalu dicolokkan kembali:

1. **Startup hanya mengaktifkan status-only heartbeat (`--resume-status`).** Akibatnya, meski PC dan HP tampil `Online` di `/accounts`, tool remote `livou-mobile` mengembalikan `503 Service Unavailable` sampai operator membuka tray secara manual, menekan **Aktifkan Kontrol Agent**, dan menyetujui dialog modal konfirmasi.
2. **Kontrol Agent (`/api/internal-native`) dan Auto Upload Terjadwal (`/api/internal-mobile-upload/jobs`) bersifat saling eksklusif**, karena masing-masing membuat proses `NativeMobileMcp` sendiri dan mencegah mode lain berjalan bersamaan. Operator terpaksa memilih salah satu atau mengganti mode secara manual.

Untuk PC farm HP kantor yang sudah dipasangkan secara privat lewat Windows DPAPI dan OAuth agent workspace, alur ideal adalah **colok USB dan langsung siap pakai** (*zero-click plug-and-play*), tanpa mengendurkan batas keamanan pada build customer maupun proteksi anti-replay saat crash.

## Keputusan

1. **Shared Serialized MCP Wrapper (`createSharedNativeMcp`) di `connector/core/mobile-platform-uploader.ts`:**
   - Membungkus satu instance `NativeMobileMcp` dengan antrean FIFO async (`enqueue`) untuk seluruh panggilan `listTools` dan `callTool`.
   - Memungkinkan **Remote Kontrol Agent (`createNativeControlRunner`)** dan **Multi-HP Auto Upload Scheduler (`createMultiDeviceUploadScheduler`)** berjalan **bersamaan** pada satu proses `@mobilenext/mobile-mcp` tanpa pernah memicu error `Native Mobile MCP session busy`.
   - Jika satu panggilan menolak (*reject*) atau dibatalkan melalui `AbortSignal`, antrean tidak macet dan tetap melanjutkan panggilan berikutnya.

2. **Loop Plug-and-Play Otomatis pada Build Internal (`nativeControlMode === true`):**
   - Pada `app.whenReady()`, build internal langsung memanggil `schedulePlugAndPlayWatch(0)` (bukan memanggil `startNativeControl()` secara langsung).
   - `plugAndPlayWatchTick()` menjalankan urutan pemeriksaan sebelum mengaktifkan sesi:
     1. Memastikan DPAPI tersedia dan memuat kredensial pairing tersimpan (`private-internal-inventory`).
     2. Memverifikasi integritas biner `adb.exe` + DLL pendamping (`verifySavedAdb`, termasuk pencocokan SHA-256 `autoResumeAdbHash` bila tersimpan). Untuk instalasi lama yang belum memiliki `autoResumeAdbHash`, konektor melakukan backfill `changeAutoResume(true)` sekali agar auto-login Windows aktif dan biner ADB terpin hash.
     3. Memeriksa keberadaan `native-control/native-host.lock` secara **fail-closed**: jika lock tertinggal dari sesi yang berakhir tidak pasti, konektor berhenti total (`Kunci sesi sebelumnya tertahan · periksa HP terlebih dahulu`) tanpa menyalakan ulang secara otomatis.
     4. Memeriksa ketersediaan USB HP lewat `adb -s <serial> get-state` (`shell: false`, `windowsHide: true`). Bila HP belum tercolok, status tray menjadi `Siap otomatis · menunggu HP dicolokkan ke USB...` tanpa pop-up error dan mengecek ulang setiap 5 detik.
     5. Begitu USB melaporkan `device`, konektor langsung menjalankan `startNativeControl()` tanpa dialog pop-up konfirmasi.
   - Setelah `reportInventory()` (pairing baru) selesai pada build internal, kotak centang auto-start Windows default aktif (`checkboxChecked: Boolean(nativeControlMode)`) dan `schedulePlugAndPlayWatch(250, true)` otomatis meng-upgrade sesi awal ke mode penuh.
   - Jika kabel USB tercabut di tengah jalan (`nativeTick`, `nativeStatusTick`, atau `autoUploadTick` gagal), konektor membersihkan sesi lalu kembali ke mode tunggu USB setiap 5 detik secara otomatis (kecuali jika `native-host.lock` tertahan atau operator menekan jeda manual).

3. **Menu Tray Terpadu & Jeda Manual (`manualPaused`):**
   - `startNativeControl()` otomatis menempelkan `attachAutoUploadToSharedMcp(sharedNative, ...)` bersamaan dengan `startNativeStatusHeartbeat(...)` dan `createNativeControlRunner(...)`.
   - Tombol terpisah `Aktifkan Auto Upload Terjadwal` yang sebelumnya saling eksklusif dihapus dari tray; menu tray internal cukup menampilkan satu toggle terpadu **Aktifkan Kontrol Agent / Matikan Kontrol Agent**.
   - Menekan **Matikan Kontrol Agent** menetapkan `manualPaused = true` dan menghentikan watcher plug-and-play sampai operator menekan **Aktifkan Kontrol Agent** kembali atau melakukan pairing ulang.

4. **Kontinuitas Sesi `mcp-session-id` Lintas Restart Konektor (Sisi Server):**
   - Saat PC Windows dinyalakan ulang atau kabel USB dicabut-colok, konektor memanggil `registerCatalog` yang mencabut baris `native_mobile_sessions` lama dan membuat baris baru.
   - `resolveLiveConnectorSession` (`lib/agent-mcp/native-client-sessions.ts`) dan `verifyClientSessionSuccession` (`lib/agent-mcp/native-user-runtime.ts`) meneruskan sesi `mcp-session-id` aktif milik klien MCP (Antigravity/Claude Code/Codex) ke sesi konektor baru **hanya** bila keempat kunci cocok persis: `workspaceId`, `bridgeId`, `generation`, dan `catalogDigest`. Jika konektor benar-benar offline, di-pairing ulang (`generation` berubah), katalog 34 tool berubah (`catalogDigest` berbeda), atau sesi klien telah dicabut (`revokedAt`), server tetap menolak fail-closed.

## Batas Keamanan & Isolasi Customer

- **Customer build (`--customer`, `CUSTOMER_STATUS_BUILD=true`) tidak berubah sedikit pun:** `nativeControlMode` dikompilasi menjadi `false`, sehingga `schedulePlugAndPlayWatch`, `startNativeControl`, dan `attachAutoUploadToSharedMcp` tidak pernah dijalankan; build customer tetap 100% status-only untuk `https://affiliate.livougroup.com`.
- **Fail-closed `native-host.lock` dipertahankan penuh:** crash atau timeout di tengah eksekusi perintah native tidak pernah di-retry otomatis.
- **Integritas biner ADB & runtime MCP dipertahankan penuh:** perubahan SHA-256 `adb.exe` (`autoResumeAdbHash`) maupun `runtime-manifest.json` (`@mobilenext/mobile-mcp@1.0.17`) tetap menolak start secara fail-closed.
- **Ruang kerja terisolasi `agent-workspace` dan daftar 34 tool resmi** tetap dipaksa oleh `createNativeControlAuthorizer`.

## Konsekuensi

- PC Windows kantor cukup dinyalakan dan HP dicolokkan lewat USB: dalam ≤ 5 detik status heartbeat, remote `livou-mobile`, dan jadwal auto-upload multi-HP semuanya aktif bersamaan tanpa klik tray atau pop-up.
- PC kantor yang sudah memasang installer versi lama perlu memasang ulang build Windows connector terbaru (`pack:native-control`) satu kali agar mendapatkan perilaku plug-and-play ini (kredensial pairing DPAPI lama otomatis terpakai kembali tanpa pairing ulang).
