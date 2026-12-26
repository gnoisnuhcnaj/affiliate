# ADR-0089: Kalibrasi selector dinamis tanpa redeploy via Remote Mobile MCP & self-healing ADB

> Dilengkapi ADR-0097: agent juga bisa menyimpan urutan langkah lengkap (Alur HP), bukan hanya selector.

- **Status:** Diterima
- **Tanggal:** 2026-12-06
- **Memperbarui:** ADR-0083, ADR-0084, ADR-0086

## Konteks

Sebelumnya, daftar pencari tombol layar Android (`CREATE_PATTERNS`, `GALLERY_ENTRY_PATTERNS`, `PUBLISH_PATTERNS`, `PROFILE_TAB_PATTERNS`, `viewsMetric`, dll.) tertanam statis di `connector/core/mobile-platform-uploader.ts`. Setiap kali aplikasi TikTok, Shopee, Instagram, atau Facebook mengubah teks tombol atau Android resource ID setelah pembaruan Play Store, tim harus mengubah kode sumber, mem-build image di GitHub Actions, men-deploy ulang di OpenShip, dan menunggu update OTA di PC kantor.

Selain itu, di lapangan ditemukan kasus daemon `adb.exe` Windows pada port `tcp:5037` macet (`protocol fault: connection reset`), yang membuat connector terus menunggu USB sampai ADB di-restart manual.

## Keputusan

1. **Kamus Selector Dinamis Aman (`connector/protocol/mobile-calibration.ts`):**
   - Menyediakan 19 role selector per platform (`tiktok`, `instagram`, `facebook`, `shopee`) plus daftar prioritas `packageNames`.
   - Menerima teks polos (`"buat video"`), Android resource ID (`"com.shopee.id:id/..."` / `"id:..."`), kecocokan persis (`"exact:..."`), dan regex terbatas (`"re:..."`) dengan validator anti-ReDoS (menolak backreference, lookbehind, dan nested quantifiers).
2. **Penyimpanan Database Tanpa Migrasi DDL (`lib/mobile-calibration-server.ts`):**
   - Disimpan sebagai JSON tervalidasi di tabel `app_settings` (`key = 'mobile_calibration_config_v1'`).
   - Disalurkan otomatis oleh `POST /api/internal-mobile-upload/jobs` (`poll_due_jobs`, `poll_due_metrics_sync`, `poll_due_account_checks`) ke seluruh Windows Connector di setiap siklus polling.
   - Pada `connector/core/mobile-platform-uploader.ts`, override dinamis diprioritaskan di depan pola bawaan kode, sehingga aturan bawaan tetap berfungsi sebagai jaring pengaman.
3. **4 Tool Kalibrasi Langsung di `/api/agent-mcp/native` (`lib/agent-mcp/native-calibration-tools.ts`):**
   - Agent yang terhubung ke URL `livou-mobile` OAuth (`devices:control`) otomatis memperoleh 4 tool pendamping:
     - `livou_get_mobile_calibration` (baca aturan aktif + 10 log kegagalan upload HP terbaru)
     - `livou_diagnose_mobile_screen` (uji dry-run dump layar + kandidat selector sebelum disimpan)
     - `livou_update_mobile_calibration` (simpan override langsung ke DB & opsional antrekan cek akun HP)
     - `livou_reset_mobile_calibration` (kembalikan platform/role ke bawaan)
   - Dieksekusi langsung di server setelah verifikasi OAuth + IAM `/accounts: manage`, tanpa mengubah katalog upstream pada test yang tidak meneruskan `appDb` dan tanpa membuka `GRANT` SQL baru pada role terbatas.
   - Panel status & tombol `Reset ke bawaan` (`AlertDialog`) tersedia di `components/native-agent-access.tsx` lewat `/api/internal-inventory/mobile-calibration`.
4. **Self-Healing Daemon ADB (`apps/device-connector/main.mjs`):**
   - Saat connector idle (tidak ada job aktif & tidak ada `native-host.lock`), kegagalan ADB bertipe `protocol fault` / `connection reset` / `cannot connect to daemon` memicu `adb kill-server` → `adb start-server` otomatis dengan cooldown 60 detik.

## Konsekuensi

- Setelah fondasi `v0.1.13` terpasang (dan ditarik OTA ke PC kantor), kalibrasi tombol/ID aplikasi HP ke depannya dapat dilakukan langsung oleh Agent yang terhubung ke website dalam hitungan detik tanpa edit kode, tanpa redeploy OpenShip, dan tanpa restart PC kantor.
- Daemon `adb.exe` yang macet saat PC idle pulih otomatis tanpa intervensi Remote Desktop.
