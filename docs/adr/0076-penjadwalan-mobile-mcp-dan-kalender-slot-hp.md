# ADR-0076: Penjadwalan Mobile MCP, Status Live HP di Workspace, dan Kalender Slot Anti-Tabrakan

Tanggal: 2026-12-05
Status: diterima (Fase 2; jarak antar akun berbeda diperbarui menjadi blok sesi 1 jam pada [ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md))

## Konteks

Pada [ADR-0075](0075-slot-akun-konten-per-perangkat.md), setiap identitas Akun Konten lintas platform dipetakan ke satu perangkat HP Android dengan batas maksimal 2 akun per HP (`workspace_device_account_slots`). Namun halaman Workspace `/content` sebelumnya hanya membaca kesiapan mesin API cloud (`PostNify` dan `Buffer`), belum menampilkan status perangkat HP yang terhubung pada akun yang dipilih, belum mencakup target `instagram` serta penjadwalan `tiktok` melalui perangkat, dan kalender Auto Post hanya memeriksa jadwal milik satu baris akun tanpa melihat jadwal akun atau platform lain yang berbagi HP fisik yang sama.

## Keputusan

1. **Pemisahan kelas mesin tetap dijaga (ADR-0022 & ADR-0035):** `mobile-mcp` tidak dimasukkan ke katalog `Automate Tools` (`PROVIDER_METADATA` / `PROVIDERS`) yang khusus untuk integrasi API cloud pihak ketiga. Kesiapan `mobile-mcp` dibaca langsung dari slot perangkat di `workspace_device_account_slots` lewat helper `usesMobileMcpForRow`.
2. **Target platform Mobile MCP:** Empat platform (`tiktok`, `instagram`, `facebook`, `shopee`) dapat dijadwalkan ke HP terikat.
   - `instagram` ditambahkan ke `AUTO_SCHEDULE_PLATFORMS`, `PLATFORM_CHIP_ORDER`, `OVERVIEW_COVERAGE_PLATFORMS`, dan diberi logo merek resmi (`public/platform/instagram.svg`).
   - `tiktok` tetap tidak otomatis digandakan oleh `buildQueue` sebagai target salinan, tetapi dapat membuat/menggunakan ulang baris antrean secara on-demand melalui `POST /api/auto-schedule/ensure-row` ketika operator menekan `Post → Auto` di Workspace.
   - Akun `facebook` atau `threads` yang sudah tertaut aktif (`connected`) ke Buffer/PostNify tetap memakai jalur API tersebut; akun `facebook` tanpa integrasi API aktif yang terikat ke HP otomatis memakai jalur Mobile MCP.
3. **Status live HP dan izin penjadwalan masa depan:** Perangkat dianggap live (`Terhubung`) bila `state = 'device'` dan `lastSeenAt` masih dalam jendela 45 detik (`DEVICE_ONLINE_WINDOW_MS`). Status live HP + `Slot X/2` ditampilkan di Workspace `/content` dan di dialog kalender. Jika HP sedang `Offline`, operator tetap dapat menjadwalkan waktu WIB masa depan (`reasonCode: 'device_offline'`, badge `HP Offline`) karena jadwal disimpan durabel di `auto_schedule_stages` (`providerId = 'mobile-mcp'`, `providerAccountId = deviceId`, `submissionSnapshot.publicationMode = 'mobile_device'`) untuk dieksekusi konektor Windows saat jam tayang tiba.
4. **Pencegahan tabrakan jadwal per HP (`DEVICE_SCHEDULE_BUFFER_MINUTES = 15`):**
   - Satu HP fisik hanya dapat mengeksekusi satu unggahan pada satu waktu. Server mengunci transaksi dengan `pg_advisory_xact_lock(hashtext('mobile-schedule-device:' || deviceId))` dan menolak jadwal baru bila ada stage aktif (`submitting`, `progress`, `unknown`) pada `deviceId` yang sama dalam rentang `< 15` menit (berlaku lintas platform dan lintas dua slot akun pada HP tersebut). HP berbeda (`HP A` vs `HP B`) tetap dapat dijadwalkan pada jam yang sama secara paralel.
   - `GET /api/auto-schedule/calendar` mengembalikan `device` dan `deviceBusyEntries` untuk baris Mobile MCP (tanpa mengubah bentuk respons untuk akun Buffer/PostNify yang tidak terikat HP), dan `AutoPostScheduleDialog` menampilkan slot cepat WIB (`09:00`, `11:00`, `13:00`, `15:00`, `18:00`, `20:00`), daftar `Jam sibuk <nama HP>`, serta validasi bentrok di sisi klien.

## Konsekuensi

- Operator dapat memilih akun di `/content`, langsung melihat HP fisik + slot + status live-nya, dan menjadwalkan unggahan TikTok, Instagram, Facebook, atau Shopee tanpa perlu membuka Buffer.
- `buildWorkspacePayload` memuat seluruh pemetaan slot perangkat dalam satu batch query tetap sehingga jumlah query `SELECT` tidak bertambah seiring jumlah baris antrean dan tetap read-only untuk viewer.
- Tahap eksekusi transfer media dari R2 ke galeri HP (Fase 3) dan runner antrean multi-HP paralel di Windows Connector (Fase 4) dapat membaca `auto_schedule_stages` ber-`providerId = 'mobile-mcp'` beserta `submissionSnapshot.mediaKeys` dan `deviceId`.
