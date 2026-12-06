# ADR-0087: Kartu Perangkat HP, Ikatan Akun Spesifik per Platform, & Sinkronisasi Kesehatan Akun Hibrida

- **Status:** Diterima
- **Tanggal:** 2026-12-06
- **Konteks terkait:** [ADR-0075](0075-slot-akun-konten-per-perangkat.md), [ADR-0076](0076-penjadwalan-mobile-mcp-dan-kalender-slot-hp.md), [ADR-0078](0078-scheduler-eksekusi-multi-hp-paralel.md), [ADR-0084](0084-plug-and-play-otomatis-windows-connector.md), [ADR-0086](0086-jalur-cepat-creator-space-sinkronisasi-views-hp-auto-update-connector-dan-dry-run.md)

## Konteks

Pada ADR-0075, pemetaan akun ke perangkat HP hanya menyimpan satu `identity_username` lintas platform (`workspace_device_account_slots`), sehingga berasumsi username TikTok, Shopee, Instagram, dan Facebook di satu HP selalu identik. Pada kondisi nyata farm HP kantor (mis. Samsung Galaxy S22), satu HP fisik sering memiliki username berbeda antar platform (contoh: TikTok `@claryna.a`, Facebook `Pucitaw Taw`, sementara Shopee dan Instagram belum terpasang).

Selain itu, tampilan `Accounts → Koneksi perangkat` sebelumnya menumpuk daftar PC bridge dan slot teknis dalam satu blok vertikal, sehingga operator tidak bisa langsung melihat per kartu HP apakah perangkat dalam kondisi aman, akun apa saja yang terhubung di setiap platform, atau apakah ada sesi yang keluar (*logout*), salah akun, atau HP terputus.

## Keputusan

1. **Skema Status Platform & Slot Akun Spesifik per Platform (`drizzle/0100_device_platform_account_health.sql`):**
   - Menambahkan kolom `accounts_check_queued_at` dan `accounts_checked_at` pada `workspace_devices`.
   - Menambahkan tabel operasional `device_platform_states` (`PK (workspace_id, device_id, platform)`) untuk mencatat status instalasi aplikasi, status login live (`unknown` | `logged_in` | `logged_out` | `app_missing` | `check_failed`), handle/nama profil aktif, dan waktu cek terakhir.
   - Menambahkan tabel operasional `device_platform_account_slots` (`PK (workspace_id, account_id)`, unik pada `(workspace_id, device_id, platform, slot_number)` dengan batas keras 2 slot per platform per HP) untuk mengikat baris `accounts.id` secara spesifik beserta `session_status` (`unchecked` | `verified` | `logged_out` | `mismatch` | `app_missing` | `error`), `detected_handle`, `status_message`, dan `verified_at`.
   - Migrasi melakukan *backfill* idempoten (`ON CONFLICT DO NOTHING`) dari `workspace_device_account_slots` yang sudah ada agar data lama langsung muncul. Mengikuti pola `drizzle/0099`, kedua tabel operasional tidak memakai RLS melainkan scoping `workspace_id` eksplisit di seluruh query agar auto-migrasi produksi berjalan tanpa `GRANT` manual.

2. **Resolusi Slot Multi-Kunci & Kesehatan Akun (`lib/device-slot-types.ts`, `lib/workspaces/device-account-slots.ts`):**
   - `getAccountDeviceSlotMap` mempertahankan kompatibilitas mundur sambil menambahkan kunci spesifik `id:${accountId}` dan `platform:${platform}:${normalizedUsername}` serta helper murni `lookupDeviceSlot` yang dipakai oleh `/api/accounts`, `provider-dispatch`, `tiktok-cart-scheduling`, `publication-calendar`, `mobile-weekly-planner`, `mobile-schedule-control`, `workspace-server`, `smart-reschedule`, dan `mobile-upload-runner`.
   - Helper `resolveAccountDeviceHealth` menggabungkan status fisik USB/PC (jendela heartbeat 45 detik) dan `sessionStatus` platform menjadi status yang tegas (`Aman · Terhubung`, `Terputus (HP Offline)`, `Sesi Logout`, `Salah Akun`, `Aplikasi Belum Ada`, `Terhubung · Belum Dicek`, `Tidak Diizinkan`), yang juga ditampilkan langsung pada kolom **Perangkat HP** di tabel **Account**.

3. **Mesin Sinkronisasi Kesehatan Akun Hibrida 3-Jalur (100% Skrip Deterministik, Rp0 Token AI):**
   - **Jalur 1 — Heartbeat Fisik 15 Detik:** mendeteksi HP terputus/offline dalam ≤45 detik.
   - **Jalur 2 — Cek Harian 24 Jam & Manual On-Demand (`poll_due_account_checks` / `complete_account_check`):** ketika HP idle (baterai ≥20% untuk cek harian, layar terbuka, tidak ada jadwal upload/cart dalam jendela `[-5m, +15m]`), Windows Connector menjalankan `createDefaultDeviceAccountChecker` (read-only: `mobile_list_apps` → luncurkan aplikasi terpasang → cek lockscreen/login wall → baca handle/nama profil via `extractActiveProfileHandle` → kembali `HOME`). Jika platform belum terikat dan handle terdeteksi cocok secara unik dengan 1 akun aktif yang belum terpasang, server menautkannya otomatis ke Slot 1 berstatus `verified`.
   - **Jalur 3 — Refresh Pasif Pasca-Eksekusi (`recordPassiveDeviceAccountHealth`):** setiap `completeMobileUploadJob` (upload, keranjang TikTok, maupun komentar) langsung memperbarui kesehatan sesi (`published` → `verified`; `login_required` → `logged_out`; `app_not_installed` → `app_missing`; `account_switch_failed` → `mismatch`) tanpa membuka layar tambahan.

4. **UI Grid Card per HP + Drawer Detail Teknis (`components/internal-inventory-connections.tsx`, `components/device-detail-sheet.tsx`):**
   - Halaman `Accounts → Koneksi perangkat` menampilkan ringkasan atas (`Total X HP`, `Y Aman`, `Z Perlu Perhatian`, tombol **Cek Semua HP**, dan **+ Hubungkan PC**) diikuti **Grid Card per HP** yang ringkas di luar (nama HP, `via <PC>`, badge status keseluruhan, 4 baris platform berlogo resmi `TikTok`, `Shopee`, `Instagram`, `Facebook` dengan akun & mini status, serta waktu cek terakhir).
   - Klik kartu HP membuka **Drawer Detail Teknis** (`Sheet`) berisi telemetri (PC bridge, heartbeat, baterai, sisa storage, kunci layar, cek terakhir), tombol **Cek & Deteksi Akun di HP Ini**, saran tautkan 1-klik bila handle terdeteksi cocok, serta form tautkan/lepas Slot 1 & 2 per platform (dengan `AlertDialog` konfirmasi dan validasi `FieldError`).
   - Daftar koneksi PC Bridge (`Cabut koneksi`) dan `<NativeAgentAccess embedded />` dirapikan di dalam panel lipat (`Collapsible`) di bawah grid HP (otomatis terbuka bila belum ada HP).

5. **Penjaga Dini (*Pre-Flight Gate*) di `/content`, Planner Mingguan, Keranjang TikTok, & Overview (`/`):**
   - Helper `getBrokenDeviceSlotIssue` (`lib/device-slot-types.ts`) hanya memblokir penjadwalan otomatis bila status sesi terkonfirmasi rusak (`logged_out`, `app_missing`, atau `mismatch`); akun baru yang `unchecked` atau error pengecekan sesaat tetap diizinkan dijadwalkan agar alur kerja tidak tersumbat.
   - `availabilityForRow`, `startMobileMcpMain`, `startMobileMcpComment`, `scheduleAllPlatformsForContent`, `getMobileWeeklyPlannerData`, dan `scheduleTikTokCartJob` langsung memblokir/melewati platform bermasalah dengan pesan Bahasa Indonesia yang jelas (`Sesi Logout`, `App Kosong`, `Salah Akun`), sementara platform sehat pada HP yang sama tetap bisa dijadwalkan.
   - Kartu **HP Kantor (Mobile MCP)** pada Overview (`/`) kini menampilkan jumlah sesi akun bermasalah (`brokenAccountSlotsCount` / badge `N Akun Perlu Cek`) agar admin segera tahu sebelum jam tayang tiba.

## Konsekuensi

- Satu HP kini dapat menghubungkan akun dengan username berbeda-beda antar TikTok, Shopee, Instagram, dan Facebook tanpa bentrok identitas, sekaligus tetap kompatibel penuh dengan jalur slot lintas-platform lama.
- Operator langsung melihat kesehatan farm HP secara visual di luar kartu dan pada tabel Account tanpa terganggu detail teknis, dan hanya membuka drawer saat perlu diagnostik atau penautan slot.
- Deteksi logout, aplikasi hilang, atau salah akun terjadi otomatis pasca-eksekusi, harian 24 jam saat idle, atau instan saat tombol **Cek Akun** ditekan — sepenuhnya deterministik tanpa biaya token AI.
