# ADR-0081: Blok Sesi Akun 1 Jam, Missed-Window Guard, dan Otonomi Farm Multi-HP

Tanggal: 2026-12-05
Status: diterima (memperbarui aturan bentrok lintas akun pada [ADR-0076](0076-penjadwalan-mobile-mcp-dan-kalender-slot-hp.md))

## Konteks

Satu HP Android kantor menampung hingga 2 identitas **Akun Konten** (`Slot 1/2` dan `Slot 2/2`, [ADR-0075](0075-slot-akun-konten-per-perangkat.md)). Pada [ADR-0076](0076-penjadwalan-mobile-mcp-dan-kalender-slot-hp.md), seluruh jadwal di HP yang sama hanya dipisahkan jeda 15 menit. Dalam operasional nyata, satu akun membutuhkan sekitar satu jam penuh untuk menuntaskan seluruh platform (TikTok, Instagram, Facebook, Shopee) beserta jeda antar unggahan tanpa harus bolak-balik berganti profil dengan akun kedua.

Selain itu, agar farm HP dapat berjalan semalaman tanpa pengawasan manusia, konektor Windows dan runner perlu menangani: jadwal basi saat HP baru menyala kembali, pergantian profil otomatis antar Slot 1 ↔ Slot 2, layar HP yang mati/terkunci, pop-up sistem/aplikasi, perekaman permalink postingan nyata, pairing multi-HP tanpa mencabut kabel USB lain, pencegahan PC Windows tidur, pembersihan berkas yatim di HP, serta visibilitas baterai dan memori HP di dashboard.

## Keputusan

1. **Blok Sesi Akun 1 Jam (`DEVICE_ACCOUNT_BLOCK_MINUTES = 60`) & Jadwalkan Semua Platform (`+00/+15/+30/+45`):**
   - Pada `deviceId` yang sama (mencakup `auto_schedule_stages` dan `tiktok_cart_jobs`), jadwal untuk **akun yang berbeda** (`normalizeUsername` berbeda) tidak boleh saling beririsan dalam rentang **60 menit** (`[T, T + 60 menit)`).
   - Jadwal lintas platform untuk **akun yang sama** tetap menggunakan jarak minimal **15 menit** (`DEVICE_SAME_ACCOUNT_BUFFER_MINUTES = 15`), sehingga operator dapat memakai aksi 1-klik **Jadwalkan Semua Platform** (`POST /api/auto-schedule/schedule-all`) untuk menjadwalkan seluruh platform aktif dalam satu sesi 1 jam (`+00`, `+15`, `+30`, `+45`).
   - Dialog kalender `AutoPostScheduleDialog` membedakan visual blok sesi akun lain (60 menit) vs jeda akun sendiri (15 menit) dan menolak pilihan yang bertabrakan.
2. **Missed-Window Guard & Smart Reschedule:**
   - Saat runner memeriksa job jatuh tempo, job yang terlambat lebih dari 45 menit (`MISSED_WINDOW_GRACE_MINUTES = 45`) atau menabrak blok sesi akun lain yang sedang aktif otomatis ditolak dengan kode `MISSED_SCHEDULE_WINDOW` agar tidak menyerobot jadwal akun berikutnya.
   - Endpoint `POST /api/auto-schedule/smart-reschedule` memindahkan job yang gagal/terlewat ke slot blok 1 jam kosong terdekat di HP yang sama dengan satu klik.
3. **Otonomi Eksekusi HP (`connector/core/mobile-platform-uploader.ts`, `mobile-device-health.ts`):**
   - **Auto-Switch Profile**: sebelum mengunggah atau memasang keranjang, driver memeriksa handle profil aktif di TikTok/Instagram/Facebook/Shopee dan otomatis berpindah ke handle target (Slot 1 ↔ Slot 2) bila berbeda; gagal bersih sebelum tombol terbitkan bila akun target tidak ditemukan.
   - **Auto-Wake & Pre-Flight Health Guard**: sebelum eksekusi, konektor membangunkan layar (`KEYCODE_WAKEUP`), menggeser lockscreen non-PIN, memeriksa apakah layar masih terkunci PIN (`DEVICE_SCREEN_LOCKED`) atau sisa penyimpanan `< 200 MB` (`DEVICE_LOW_STORAGE`), serta menutup pop-up umum (*Nanti*, *Lewati*, *Tutup*) dan kembali ke `HOME` sesudah job selesai.
   - **Humanized Timing & Real Permalink Capture**: jeda langkah dan koordinat tap diberi variasi kecil yang terukur; setelah posting selesai, driver mencoba menyalin URL asli melalui *Bagikan → Salin tautan* dan membaca clipboard Android sebelum jatuh ke fallback aman.
4. **Hardening Windows Connector & Telemetri Kesehatan HP (`apps/device-connector/main.mjs`):**
   - Pairing USB saat lebih dari satu HP tersambung menampilkan dialog pemilih perangkat sehingga operator tidak perlu mencabut kabel HP lain yang sedang bekerja.
   - Electron mengaktifkan `powerSaveBlocker` (`prevent-app-suspension`) saat runner aktif dan menyapu folder yatim `/sdcard/DCIM/LivouUpload` saat startup.
   - Polling job mengirimkan telemetri baterai (`battery_percent`), sisa penyimpanan (`storage_free_mb`), dan status kunci layar (`screen_locked`, migrasi `0099`) ke `workspace_devices` untuk ditampilkan di `/accounts → Koneksi perangkat`.

## Konsekuensi

- Kalender per HP mencegah bentrok antar dua akun dengan jendela 1 jam yang realistis, sementara satu akun tetap cepat dijadwalkan ke 4 platform dalam satu klik.
- HP yang sempat offline tidak merusak antrean jam berikutnya ketika menyala kembali.
- Operator dapat memantau baterai rendah, memori penuh, atau HP terkunci PIN langsung dari dashboard sebelum jadwal malam dimulai.
