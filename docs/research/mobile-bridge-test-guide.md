# Panduan uji fondasi Device Bridge

Status: lokal; belum deploy, belum diuji dengan Android nyata. Panduan ini untuk runner CLI inventory lama (`scripts/mobile-bridge.mjs`), bukan connector screenshot. Pilot screenshot + tray Windows sekarang ada terpisah: lihat [hasil verifikasi dan gate Windows](windows-screenshot-pilot.md) serta `apps/device-connector/README.md`. Windows unpacked build berhasil, Setup installer belum berhasil. Tidak ada upload/posting nyata.

## Yang sudah dibangun

- Koneksi Mobile MCP existing mempunyai panel status bridge, kode pairing, daftar device, pemetaan akun ke serial dan tombol pemeriksaan akun.
- Pairing code random192bit, sekali pakai, berlaku10menit; server hanya menyimpan hash. Token scoped per koneksi random256bit juga disimpan hash. Cabut akses membatalkan token/paircode dan mengubah job berjalan menjadi unknown.
- Komputer kantor mengirim heartbeat lewat HTTPS keluar. Tidak perlu Chrome kantor atau port ADB publik. HTTP hanya diperbolehkan runner untuk localhost.
- Job verify_account mengikat connection, serial, Akun/platform/username dan revision binding. Claim token tersendiri; satu job running/unknown per serial. Job lewat120detik menjadi unknown dan tidak auto-retry. Hasil idempotent untuk payload yang sama; serial/platform/claim/binding salah ditolak.
- Hasil observasi username matched tidak mengubah provider menjadi connected/siap publish; proof native akun dan executor belum selesai. Daftar devices yang dilaporkan bridge adalah inventory dipercaya, bukan hardware attestation.
- Penyimpanan menggunakan app_settings terpisah per connection dengan transaction advisory lock. Cocok fondasi/pilot kecil, bukan antrean besar. Terminal job dibatasi100histori + maksimal100job aktif. Tidak ada schema migration tambahan.

## Prasyarat besok

1. Tentukan komputer kantor Windows/macOS/Linux dan Node22+ diPATH.
2. Pasang Android platform-tools (ADB) dari sumber resmi. ADB belum ditemukan di mesin development saat pemeriksaan sesi ini; tidak di-install otomatis.
3. HP Android: Developer options, USB debugging, kabel data, setujui RSA komputer. Jangan root atau buka ADB ke internet.
4. Jalankan aplikasi development user-host seperti biasa (hanya1proses PGlite). Untuk akses di luar kantor, website perlu server yang bisa dijangkau viaHTTPS. Runner tidak menganggaplocalhostlaptoplain sebagaiVPS.
5. Salin script scripts/mobile-bridge.mjs ke komputer kantor; script hanya memakai Nodebuiltins+adb. Tidak memerlukan paket dependency baru atau source/env/database aplikasi. Jangan menyalin .env produksi kekomputer bridge.

## Urutan tes

1. Accounts → Automate Tools → New Tools → Mobile MCP; beri nama koneksi.
2. Klik Buat kode pairing. Catat ID koneksi dan kode yang baru tampil, jangan kirim kechat/log publik.
3. Komputer kantor: `node mobile-bridge.mjs doctor` memeriksa ADB dan inventory. Pastikan serial cocok denganHPfisik; stateharusdevice,bukanunauthorized/offline.
4. Jalankan `node mobile-bridge.mjs pair`. Masukkan origin website, IDkoneksi dan kode ketika diminta. Token disimpan di `~/.affiliate-device-bridge/config.json` mode0600; perlindungan file Windows memerlukan ACL OS/operator, modePOSIX bukanjaminanWindows.
5. Jalankan `node mobile-bridge.mjs once` untuk satu heartbeat/poll, atau `node mobile-bridge.mjs run` untuk loop10detik. Hentikan gracefulCtrl+C. Belum ada installer OSservice/autostart.
6. Website Refresh status; bridge Online bila heartbeat<45detik. Daftar serial muncul. Nama saatini diambil dari modelADB, bukan nama customperdevice.
7. Dari registry Akun TikTok/Shopee, hubungkan ke Mobile MCPconnection. Di kartu bridgepilih Android untukakun.
8. Klik Periksa akun diHP. Runner menerima verify_account, lalu menjawab needs_action: executorbelumdikonfigurasi. Ini hasil yang BENAR untukfondasisaatini, bukan bukti akun sudah diperiksa. Tidak ada aplikasi dibuka, login, atau publish.
9. Cabut bridge diwebsite. Perintah berikutnya harusditolak. Pairulanguntukcredentialbaru.

## Langkah yang masih wajib sebelum posting

- Install/pin Mobile MCP dan konfigurasi Hermes pada komputer kantor; pilih model/budgetdan izin eksekusi. Ini belum dijalankan dan belum ditagihkan.
- Adapter tool allowlist dengan serial device yang dipatok, verifikasi screenshot/accessibility, evidence dan identitas actual sebelum hasil observedbolehdikirim.
- Durable receipt runner dan recovery ketika completionACKhilang. Saatini networkfailure tidak menghasilkanblindretryjob; ia tertahanunknown, pemulihan manualoperatorbelumadaUI.
- Human approval publish, media transfer Library→galeriAndroid, cekproduk/keranjang/musik, readback URLpost; tidak ada postingjob/APIpadafondasiini.
- Perdevicefencing/mutexlokal lintasbridge: protokol saatini serialisasi hanya dalam satukoneksi. Jangan pair komputer yang bisa mengendalikanHPsama ke beberapakoneksi sekaligus. Isolasiperangkat lintasbridge dan pemeriksaanlokal sebelum tiap aksi wajibuntukreleaseexecutor.
- Auditlogaktor/retensibukti,ratelimit endpointmachine,persistensiWindowskeychain,productionloadtests,installerdaemon+autostartmasihpending. Tidak mengklaimreadinessprod.

## Endpoint internal

Browser: GET/POST `/api/automate-tools/mobile-mcp/connections/{id}/bridge`; View untukstatus, Manage+sameorigin untukpair/revoke/bind/verify.
Machine: POST `/api/mobile-bridge/{id}` dengan action pair/heartbeat/claim/complete; pairingcodeatau scopedbearer wajib. Proxy hanya melewatkan routing; handler melakukan autentikasi sendiri. Tidak ada input command/Python/shellbebas. Bukan endpointHermesagentexisting; specRESTagenttidakdiubah.

## Bukti lokal

39teststerpilih5filePASS; TypeScript dan syntaxNodePASS. DBteststerisolasi membuktikanpaironce/hashonly/wrongtoken/wrongserial/idempotentresult/jobtimeout/revocation. BrowserfixturepanelpairingPASS screenshotdiperiksa;Affiliate-QCditutupfixtureSIGTERM. Tidak mengaksesdata/pg,HP,storage,provideratauproduksi.
