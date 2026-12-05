# ADR-0077: Transfer Media dari Cloudflare R2 ke Galeri HP via Windows Connector dan ADB

Tanggal: 2026-12-05
Status: diterima (Fase 3)

## Konteks

Pada [ADR-0076](0076-penjadwalan-mobile-mcp-dan-kalender-slot-hp.md), jadwal unggahan `mobile-mcp` menyimpan daftar `mediaKeys` di `auto_schedule_stages.submission_snapshot`. Namun aplikasi sosial media di Android (TikTok, Instagram, Facebook, Shopee) mengambil foto/video dari galeri lokal perangkat, bukan dari URL Cloudflare R2, dan domain publik `*.r2.dev` tidak boleh diandalkan langsung dari jaringan lokal maupun dibaca tanpa otorisasi bridge.

## Keputusan

1. **Endpoint Streaming Terautentikasi Bridge (`GET /api/internal-mobile-upload/media`):**
   - Pengecualian di `proxy.ts` hanya diberikan pada path eksak `/api/internal-mobile-upload/media` (bukan subpath).
   - Handler memverifikasi `Authorization: Bearer wbridge_<bridgeId>_<secret>` melalui `public.workspace_bridge_verify` (`resolveScopedBridgeCredential`) dan memastikan `queueId` memiliki stage `main` aktif (`submitting` / `progress` / `unknown`) ber-`providerId = 'mobile-mcp'` yang dipin ke perangkat milik `scope.workspaceId` + `scope.bridgeId`. Bridge pada satu PC tidak dapat membaca media milik bridge lain maupun kunci bucket sembarang.
   - Request tanpa parameter `index` mengembalikan manifest berurutan (`MobileUploadMediaManifest`); request dengan `index=<0..N>` mengalirkan byte langsung dari R2 melalui `getMediaStream` (`lib/r2.ts`) tanpa memuat seluruh video reel ke RAM server.
2. **Penamaan Berkas Deterministik & Aman (`connector/protocol/mobile-upload-media.ts`):**
   - Setiap job diisolasi pada `<stagingRoot>/<jobId>/` di Windows dan `/sdcard/DCIM/LivouUpload/<jobId>/` di HP Android, dengan nama berkas ASCII deterministik `01_item.<ext>`, `02_item.<ext>` agar urutan slide carousel tetap utuh serta bebas karakter traversal maupun metakarakter shell.
3. **Alur Transfer, Verifikasi Byte, dan Dual MediaStore Scan (`connector/core/mobile-media-transfer.ts`):**
   - Windows Connector mengunduh stream media ke folder temp privat (batas 250 MB per berkas) sambil menghitung SHA-256 dan memeriksa kesesuaian `Content-Length` agar unduhan terpotong langsung ditolak.
   - Setelah memastikan `adb -s <serial> get-state` bernilai `device`, konektor menjalankan `adb push` (dengan `shell: false`), menyetel mtime perangkat melalui `touch` agar berkas muncul paling atas di urutan *Recent* galeri, memverifikasi ukuran byte di HP melalui `stat -c %s`, lalu memicu indeks galeri dengan `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE` serta `content call --uri content://media --method scan_file` (best-effort untuk Android 11–15).
4. **Rollback Atomik dan Pembersihan Pasca-Unggah:**
   - Kegagalan pada tahap unduh maupun `adb push`/verifikasi langsung menghapus folder temp Windows dan `/sdcard/DCIM/LivouUpload/<jobId>` di HP.
   - Setelah unggahan selesai, `cleanupJobMedia` menghapus folder temp Windows, menghapus folder `/sdcard/DCIM/LivouUpload/<jobId>` di HP, dan membersihkan entri MediaStore (`content delete --uri content://media/external/file`) agar tidak tersisa thumbnail kosong. `sweepStaleLocalStaging` membersihkan folder temp terbengkalai saat konektor menyala ulang.

## Konsekuensi

- Fase 4 (scheduler multi-HP paralel di Windows Connector) dapat langsung memanggil `stageJobMediaToDevice` sebelum membuka aplikasi target via Mobile MCP dan memanggil `staged.cleanup()` pada blok `finally`.
- Memori server dan memori Windows Connector tetap terikat karena media dialirkan per chunk hingga 250 MB per item.
