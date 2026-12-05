# ADR-0083: Kalibrasi Format Nyata `@mobilenext/mobile-mcp` dan Planner Mingguan Multi-HP (`Jam × HP` + Batch Auto-Fill)

Tanggal: 2026-12-05
Status: diterima

## Konteks

Sebelum Windows Connector (`apps/device-connector`) dan runner Mobile MCP dijalankan secara penuh pada HP Android kantor, pemeriksaan langsung terhadap paket `@mobilenext/mobile-mcp@1.0.17` (`lib/format-elements.js` dan `lib/server.js`) mengungkap dua ketidaksesuaian kontrak format antara driver unggahan dengan respons asli tool MCP:
1. `mobile_list_elements_on_screen` mengembalikan prefiks `"Found these elements on screen: [...]"` untuk `format: "json"` serta format teks ringkas satu baris per elemen (`@e1 TextView text="..." id="..." at=x,y size=WxH [disabled]`) untuk `format: "text"` — bukan JSON array polos.
2. `mobile_clipboard` membaca clipboard ketika parameter `text` dikosongkan (`{}`), bukan melalui `{ action: "get" }`.
3. Aplikasi TikTok wilayah Indonesia (`com.ss.android.ugc.trill`) mengekspos handle profil dan deskripsi video melalui resource-id `:id/title` dan `:id/desc`.

Di sisi operasional dashboard `/content`, penjadwalan per satu Content di Workspace sudah berjalan, namun ketika tim menyiapkan puluhan Content untuk 3–5 HP selama satu minggu penuh, operator membutuhkan tampilan matriks visual **Jam × HP** (terlihat jelas blok 1 jam Slot 1 vs Slot 2) serta **Batch Content Planner** untuk mengisi slot kosong seminggu sekaligus.

## Keputusan

1. **Kalibrasi Parser, Clipboard, & Selector SEA (`connector/core/mobile-platform-uploader.ts`):**
   - `parseScreenElements` diekspor dan mendukung ketiga format sekaligus: JSON array/object polos, JSON berawalan teks `"Found these elements on screen: [...]"`, serta format teks ringkas `@mobilenext/mobile-mcp@1.0.17` (termasuk konversi `at=x,y` + `size=WxH` ke titik tengah tap dan mengecualikan elemen berflag `disabled`).
   - Pembacaan clipboard pada `capturePublishedPermalink` diubah ke `mobile_clipboard` dengan `{}` (tanpa `text`).
   - Selector SEA/Indonesia diperkaya dengan `com.ss.android.ugc.trill:id/title`, `:id/desc`, `unique_id`, `nickname`, `keranjang kuning`, `etalase`, dan `produk affiliate`, disertai helper murni `diagnosePlatformScreenElements` untuk kalibrasi dump layar HP tanpa efek samping.
2. **Kalender Grid Visual Multi-HP & Batch Content Planner (`lib/mobile-weekly-planner-shared.ts`, `lib/mobile-weekly-planner.ts`, `/api/auto-schedule/weekly-planner`, `components/mobile-weekly-planner-dialog.tsx`):**
   - `GET /api/auto-schedule/weekly-planner` memuat peta 7 hari WIB (`08:00–21:00`), daftar HP kantor beserta pasangan `Slot 1` / `Slot 2` dan telemetri baterai, blok aktif (baik upload konten maupun `tiktok_cart_jobs`), serta daftar kandidat Content siap vs belum siap beserta alasan eksplisitnya.
   - `POST /api/auto-schedule/weekly-planner` menyediakan dua mode:
     - `mode: 'preview'`: menjalankan simulator deterministik `simulateWeeklyBatchPlan` tanpa menulis DB — menempatkan Content ke blok 1 jam kosong per HP (`+00/+15/+30/+45` menit lintas platform), menjaga jarak 60 menit antar Slot 1 ↔ Slot 2, menghormati jadwal upload & keranjang eksisting, serta membatasi ritme harian `maxBlocksPerAccountPerDay` (`1`, `2`, `3`, atau tanpa batas).
     - `mode: 'commit'`: mengeksekusi `scheduleAllPlatformsForContent` per item hasil simulasi dengan proteksi advisory lock yang sama.
   - UI `MobileWeeklyPlannerDialog` dipasang di header `/content` tanpa menambah fetch saat cold mount.

## Konsekuensi

- Driver Mobile MCP kini selaras penuh dengan format respons dan skema Zod aktual dari `@mobilenext/mobile-mcp@1.0.17` sebelum build produksi konektor dipakai di PC Windows kantor.
- Operator dapat memantau kepadatan blok 1 jam lintas HP dalam satu layar dan menjadwalkan batch Content untuk satu minggu penuh melalui simulasi terlebih dahulu.
- Tidak diperlukan migrasi tabel database baru.
