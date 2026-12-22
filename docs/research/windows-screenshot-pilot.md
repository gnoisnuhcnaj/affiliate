# Pilot screenshot web → Windows connector

Tanggal awal: 2026-11-14; verifikasi nyata terakhir: 2026-11-16. Single-owner test menggunakan protokol pilot global existing. Bukan pengganti bridge workspace terstruktur, bukan akses pelanggan komersial. Tidak ada deployment, migrasi produksi, model berbayar atau posting.

## Stabilisasi source/build — 2026-11-16 malam

- Added typed redacted failure stages, bounded initialization retry with fresh MCP client (1s/3s), abortable backoff, failed runner latch preventing further claims, and native count-only Diagnosis USB fixed-argument ADB read. No generic job retry or physical-device filter changes.
- 28 tests /9files PASS, TypeScript/lint/syntax/diff PASS, Windows unpacked rebundle and packaged-runtime checks PASS. Test canaries verify raw secrets are not diagnostic text. Lost completion still retains lock and subsequent runOnce sends no requests.
- User declined new tooling. Installer preflight correctly refuses this Mac before NSIS execution; compatible approved Windows x64 build environment remains missing. No successful Setup, tool installation, CI or release.
- Update: the newer diagnostic build was transferred with matching SHA256 and run in a fresh Windows folder. Native Diagnosis USB reported 1 ready, 0 unauthorized, 0 offline; app then exited. This does not verify end-to-end reconnect or phone control. Website-control expansion is tracked separately in `website-mobile-control.md`. Initialization retry is implemented; inventory/job failures remain conservative stop/manual restart. Automatic network recovery, stop-during-initialize race stress and descendant-process containment are not claimed complete. Empty-inventory root cause remains unresolved.

## Hasil nyata Windows dan HP — 2026-11-16

- Paket unpacked dikirim privat melalui Taildrop, ukuran 174102965 byte dan SHA256 cocok dengan sumber; ekstraksi ke folder uji baru. Bukan Setup installer.
- Aplikasi Windows berhasil dijalankan sebagai user biasa tanpa melewati UAC/SmartScreen. Tray, startup pemeriksaan ACL, pemilih ADB native, pairing, DPAPI encrypt/decrypt credential, MCP handshake, dan heartbeat HTTPS ke MacBook terverifikasi.
- ADB, backend mobilecli, probe stdio MCP asli, dan kemudian connector melaporkan S22 yang sama sebagai Android fisik online. Inventory sempat kosong; sesi baru berhasil tanpa perubahan filter/kode. Penyebab temporal/environment belum dipastikan; recovery/reconnect bukan gate yang sudah selesai.
- Tepat satu job screenshot nyata dipin ke HP dan selesai `captured`. Evidence privat HTTP200 JPEG5596byte, no-store, berhasil dibaca dan diperiksa visual. Tampilan gelap dengan indikator pengisian daya; **bukan bukti HP terkunci**, dan bukan verifikasi layar Home/aplikasi/identitas akun. Tidak ada wake/unlock/tap/type/posting atau capture ulang.
- Setelah tes: connector dihentikan, credential bridge dicabut melalui API (paired=false/online=false/activeJobs=0/liveEvidence=false), rule HTTPS Serve milik pilot dimatikan (status{}), server pilot dihentikan SIGTERM graceful dengan exit0. Tailscale/remote desktop umum tetap tidak diubah. Database uji, receipts, file pairing kedaluwarsa dan file temporer privat dipertahankan; tidak ada klaim penghapusan fisik dari backup/host.
- Final targeted safety regression: 10 tests /5files PASS; TypeScript dan diff check PASS. Full suite/production build tidak dijalankan. Bukti gambar HP tidak dimasukkan repo atau dipublikasikan.

Bagian baseline di bawah mencatat keadaan pengujian sintetis sebelum milestone nyata ini; klaim belum-dijalankan di sana bersifat historis.

## Implementasi

- `lib/mobile-bridge.ts`: antrean eksplisit `screenshot`, claim dengan capability `kinds`, generasi bridge, checkpoint authenticated sebelum pembacaan, hasil `captured` terpisah dari pemeriksaan akun. Runner lama tanpa capability tidak mengambil screenshot job.
- POST machine `/api/mobile-bridge/{id}`: `check` dan `complete_screenshot` dengan serial/platform/generation/claim token. Stream body maksimal 2.8 MB; data base64 maksimal 2 MiB decoded; PNG/JPEG only. Jenis screenshot tidak dapat diselesaikan lewat observed username.
- GET privat `/api/automate-tools/mobile-mcp/connections/{id}/bridge/evidence/{jobId}`: fresh Accounts manage permission, MIME raster, no-store, nosniff, same-origin resource policy, sandbox CSP. Tidak memakai URL publik S3.
- Evidence: enkripsi helper existing AES-GCM dengan `CREDENTIALS_SECRET`; tanpa kunci antrean/penyimpanan gagal tertutup. Maksimal satu image per koneksi; diganti screenshot berikutnya, dicabut saat revoke, tidak tersedia setelah lima menit. Physical ciphertext cleanup terjadi pada successful bridge mutation berikutnya, **bukan jaminan penghapusan fisik tepat lima menit**, dan backup DB belum ikut dihapus. Penyimpanan app_settings JSON ini tetap pilot, bukan tenant/evidence store komersial.
- `connector/pilot/runner.ts`: fixed HTTPS endpoint/no redirect, bounded response, typed jobs only, exact serial, fresh check melalui authorize callback, deadline/abort, minimal local receipt sebelum screen read, host-wide serial file lock. Timeout/lost ACK/crash tidak memicu retry screenshot; lock tertahan untuk rekonsiliasi operator. Tidak ada screenshot lokal, navigasi, login, tap/type atau AI.
- UI existing `MobileBridgePanel`: konfirmasi risiko data sensitif sebelum antrean screenshot, tautan evidence privat, pairing JSON download. Tidak ada tombol unduh installer karena Setup belum berhasil.
- `apps/device-connector/`: paket terpisah Electron main-only tray/native dialogs, satu instance per user, consent pairing/start, credential DPAPI tanpa fallback, startup private ACL setup+check, shutdown, exact dependency pins dan lockfile. Tidak ada desktop dashboard/renderer, updater atau auto-start.

## Hasil verifikasi

- Update sore: 25 tests / 8 files PASS, termasuk child-only ADB PATH tanpa mengubah environment host. Menu native Pilih adb.exe memilih executable lokal beserta companion DLL, consent eksplisit, hanya berlaku selama sesi connector. Test stdio fixture memakai path.basename agar kompatibel separator Windows. Node tidak ditemukan pada PATH komputer kantor; bukan bukti Node tidak terpasang di seluruh disk, dan runtime connector tetap dibundel sendiri. Paket Windows unpacked dibangun ulang PASS; Setup installer dan real Windows connector belum terverifikasi.
- Baseline pagi 24 tests / 8 files PASS: pilot DB→runner→private evidence round-trip, authorization, malformed payload, replay, stale generation/mapping, offline/revoke, unsupported verify needs_action, receipt crash/no-retry, adapter synthetic stdio dan regresi legacy. Tests tidak memakai DB `data/pg`.
- `tsc --noEmit`, targeted ESLint (0 errors; existing panel `set-state-in-effect` warning), Node syntax dan `git diff --check` PASS.
- Browser QC real component via Vite fixture tanpa DB/HP di `Affiliate-QC`: Batal mengirim nol request; Setuju mengirim tepat satu screenshot request; dialog tertutup setelah respons; lebar390px tanpa horizontal overflow. Screenshot diperiksa; task space ditutup. Fixture tidak membuktikan halaman Next live/izin runtime nyata. Ego Lite memberi notice versi baru; tidak di-upgrade.
- `node build.mjs` dan Windows x64 unpacked packaging PASS. File aplikasi PE32+ x86-64, packaged resolution Mobile MCP/SDK/Zod serta binary mobilecli Windows dan entry manifest dicek. Ukuran direktori sekitar442MiB, perlu seluruh direktori.
- **NSIS Setup gagal** di macOS arm64: `makensis: spawn Unknown system error -86`. Tidak memasang Rosetta, tidak mengubah sistem, tidak membuat/mempublikasikan installer sukses. File aplikasi `win-unpacked/Device Connector TEST.exe` bukan Setup installer dan belum pernah dijalankan di Windows.
- Initial packaging dependency versi lama ditolak pnpm `ERR_PNPM_EXOTIC_SUBDEP`; tooling diperbarui ke exact26.18.0, bukan menonaktifkan guard. Build scripts dependency tetap tidak dijalankan. Windows optional binary ditambahkan lewat supportedArchitectures dalam workspace package terpisah.

## Gate berikutnya

1. Windows build host: hasilkan NSIS installer uji, clean VM install/uninstall, verifikasi DPAPI/ACL, tray, pairing, process tree stop dan reboot. Signing dan release channel tetap belum ada.
2. ADB resmi/vendor driver/USB consent terpisah, tidak dibundel. Periksa lisensi transitive; `mobilecli` terpasang menyatakan FSL-1.1-ALv2. Tidak menganggap boleh didistribusikan komersial tanpa review.
3. Approved HP uji: pastikan screenshot serial A/B tidak tertukar dan periksa side effects binary upstream. readOnlyHint bukan jaminan bahwa dependency tidak memasang agent/subprocess.
4. Seluruh dependency signed manifest, Windows Job Object/descendant containment, replay/rate/quota/audit, retention+cleanup nyata, scoped evidence dan tenant isolation sebelum customer release.
5. Identitas TikTok/Shopee actual/readback dan posting pipeline belum dikerjakan. Screenshot dan status captured bukan proof akun benar, izin publish, atau Unggahan.

Panduan package: `apps/device-connector/README.md`. Panduan CLI lama tetap berlaku untuk inventory saja; jangan memakainya untuk screenshot. Legacy agent REST/MCP spec tidak berubah karena endpoint pilot ini bukan API agent tersebut.
