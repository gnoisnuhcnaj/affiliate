# 0075 — Slot Akun Konten per perangkat (maksimal 2 akun per HP)

Tanggal: 2026-12-04
Status: diterima (Fase 1 implementasi lokal)

## Konteks

Satu identitas **Akun Konten** lintas platform (misalnya `sliceoflivou` untuk TikTok, Instagram, Facebook, dan Shopee) perlu dioperasikan dari satu HP Android yang terhubung lewat Windows connector + Mobile MCP, sementara satu PC Windows dapat melayani 2–5 HP secara paralel. Untuk mencegah pelanggaran pembatasan platform akibat terlalu banyak akun berjalan dari satu IP/perangkat yang sama, setiap HP harus dibatasi keras maksimal **2 identitas Akun Konten**.

Tabel `workspace_device_bindings` sebelumnya hanya memetakan baris per `accountId`, belum mengelompokkan identitas lintas platform (`normalizeUsername`), dan belum menegakkan batas maksimal 2 akun per HP di tingkat database maupun API/UI `/accounts`.

## Keputusan

1. **Tabel `workspace_device_account_slots` (migrasi 0098):**
   - Menyimpan relasi `(workspace_id, device_id, identity_username, slot_number)` dengan `PRIMARY KEY (workspace_id, identity_username)` agar 1 identitas Akun Konten hanya bisa terpasang ke 1 HP, serta `UNIQUE (workspace_id, device_id, slot_number)` + `CHECK (slot_number in (1, 2))` agar Postgres sendiri menjamin batas maksimal 2 akun per HP.
   - Satu identitas Akun Konten (`normalizeUsername(username)`) dihitung **1 slot** walaupun memiliki akun di banyak platform (TikTok, Instagram, Facebook, Shopee).
   - Tabel mengaktifkan RLS `workspace_device_account_slots_scope` serta terdaftar di daftar pemeriksaan `pg_has_role` non-owner pada `withWorkspaceTransaction`, `withScopedBridgeTransaction`, dan `withRestrictedDcrTransaction`.
2. **Transaksi server & sinkronisasi binding (`lib/workspaces/device-account-slots.ts`):**
   - `assignAccountIdentityToDevice` mengunci `pg_advisory_xact_lock` berurutan atas kunci perangkat dan identitas untuk mencegah balapan paralel, memverifikasi perangkat aktif (bridge belum dicabut) dan minimal satu baris `accounts` aktif, menolak pemindahan sebelum dilepas, serta menolak pengisian ke HP yang sudah 2/2.
   - Untuk baris `accounts` yang sudah memiliki `workspace_id`, `workspace_device_bindings` ikut disinkronkan agar pemeriksaan perangkat tetap selaras.
   - `listAccounts` membaca `getAccountDeviceSlotMap` secara batch sehingga `/api/accounts` dan tabel `/accounts` menampilkan kolom **Perangkat HP** (`deviceName · Slot X/2`) untuk setiap platform milik identitas terkait.
3. **Endpoint & UI `/accounts → Koneksi perangkat`:**
   - Menambahkan `GET/POST /api/internal-inventory/device-slots` melalui `handleInternalInventoryDeviceSlots` dengan verifikasi sesi, origin, izin `canManageDeviceConnections`, dan `withWorkspaceTransaction` (`/accounts` `manage`). Operasi baca/tulis slot dieksekusi pada `sessionDb` setelah otorisasi terverifikasi agar konsisten dengan data `accounts` yang juga mencakup baris legacy `workspace_id IS NULL`.
   - Kartu perangkat di `InternalInventoryConnections` menampilkan `X/2 akun`, **Slot 1** & **Slot 2** beserta badge platform yang tergabung, tombol `+ Pasang Akun` (Dialog validasi field), status `Penuh (2/2)` saat kedua slot terisi, dan konfirmasi `AlertDialog` untuk melepas akun.

## Batas verifikasi

- Pengujian lokal memverifikasi migrasi PGlite, constraint `CHECK (slot_number in (1, 2))`, batas 2 akun per HP, aturan 1 identitas lintas platform = 1 slot, gate HTTP `/api/internal-inventory/device-slots`, dan interaksi UI `InternalInventoryConnections`.
- Eksekusi jadwal penarikan media R2 → ADB → Mobile MCP serta kalender slot sibuk per HP berada pada fase implementasi berikutnya; provisioning grant template produksi di `scripts/internal-inventory-*-grants.sql` tetap mengikuti proses deploy resmi.
