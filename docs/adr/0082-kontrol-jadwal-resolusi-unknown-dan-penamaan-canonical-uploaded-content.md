# ADR-0082: Kontrol Jadwal Operator, Resolusi `Perlu Cek HP`, Visibilitas Overview, dan Penamaan Canonical `/uploaded` & `/content`

Tanggal: 2026-12-05
Status: diterima

## Konteks

Setelah seluruh alur penjadwalan, eksekusi multi-HP, dan antrean keranjang TikTok aktif ([ADR-0075](0075-slot-akun-konten-per-perangkat.md)–[ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md)), operator harian masih membutuhkan tiga hal:
1. Kendali penuh atas jadwal aktif dan hasil tidak pasti: membatalkan atau mengubah jadwal HP yang belum berjalan, menyelesaikan status **Perlu Cek HP (`unknown`)** dalam satu klik setelah mengecek fisik HP, mengisi caption cepat dari Template Caption, serta melihat gabungan jadwal & riwayat semua HP di `/content`.
2. Visibilitas kesehatan farm Mobile MCP di halaman `Overview` (`/`) — termasuk memperbaiki perhitungan isu publikasi agar TikTok dan Instagram ikut terhitung — serta identitas HP pengunggah dan filter perangkat di `/uploaded`.
3. Penyelarasan penamaan kode yang sebelumnya tidak sinkron dengan nama halaman (`/uploaded` masih memanggil `/api/unggahan`, `UnggahanPanel`, `NewUnggahanDialog`, `api-unggahan.ts`; dan komponen `/content` seperti `Workspace`, `WorkspaceContent`, `ContentEditPanel` masih memakai istilah `product` / `ProductForCarousel`) tanpa merusak kontrak eksternal, data database, atau test yang sudah ada.

## Keputusan

1. **Kontrol Jadwal & Resolusi `Perlu Cek HP` (`lib/mobile-schedule-control.ts`):**
   - `claimStage` mengizinkan klaim ulang jadwal `mobile-mcp` berstatus `progress` yang belum dikunci runner (`claimedByDeviceId === null`) sehingga operator dapat menekan **Ubah Jadwal** tanpa membatalkan manual lebih dulu.
   - `POST /api/auto-schedule/cancel-schedule` membatalkan jadwal `mobile-mcp` atau `tiktok_cart_jobs` yang belum diklaim perangkat dan mengembalikan status ke `Menunggu` dengan konfirmasi `AlertDialog`.
   - `POST /api/auto-schedule/resolve-unknown` menyediakan resolusi 1-klik di `MobileFailureDetailDialog` untuk stage maupun cart job berstatus `unknown`: **Sudah Tayang — Simpan Link** (membuat/memperbarui Unggahan atau menandai keranjang) atau **Belum Tayang — Reset Jadwal** (mengembalikan ke `Menunggu`).
   - `AutoScheduleDraftFields` menyediakan tombol **Isi dari Template** menggunakan `templateCaption` dari server, dan drawer **Jadwal & Riwayat HP** (`GET /api/auto-schedule/mobile-timeline`) dipasang di `/content`.
2. **Visibilitas `Overview` (`/`) & `/uploaded`:**
   - `getPublicationIssues` di `lib/overview.ts` diperluas mencakup seluruh platform publikasi termasuk `tiktok` dan `instagram`.
   - `Overview` menampilkan kartu **HP Kantor (Mobile MCP)** (HP online, jadwal hari ini, gagal/perlu cek) serta jumlah video siap dijadwalkan pada kartu **Keranjang TikTok**.
   - `/uploaded` menampilkan badge perangkat HP (`providerId = 'mobile-mcp'`) pada kolom **Metode Post** dan filter **Perangkat HP**.
3. **Penamaan Canonical `/uploaded` & `/content` Tanpa Breakage (Mengikuti Pola [ADR-0061](0061-penamaan-canonical-creator-space.md)):**
   - **API & Library `/uploaded`**: handler utama dipindahkan ke `app/api/uploaded/**` (`UPLOADED_API = '/api/uploaded'`), dengan `GET /api/uploaded` mengembalikan `{ uploaded, unggahan }` dan modul canonical `lib/api-uploaded.ts`, `lib/api-uploaded-metrics.ts`, `lib/uploaded-client.ts`. Seluruh route `app/api/unggahan/**` dipertahankan sebagai thin re-export dengan literal `export const dynamic = 'force-dynamic'`.
   - **UI `/uploaded`**: implementasi dipindahkan ke `components/uploaded-panel.tsx` (`UploadedPanel`) dan `components/uploaded-form-dialog.tsx` (`UploadedFormDialog`, `UploadedData`), sementara `components/unggahan-panel.tsx` dan `components/new-unggahan-dialog.tsx` dipertahankan sebagai thin compatibility shims.
   - **UI `/content`**: dibuat `components/content-carousel-modal.tsx` (`ContentCarouselModal`, `ContentCarouselBody`, `ContentForCarousel`), `ContentEditPanel` memakai `ContentEditItem` dan prop `content`, `WorkspaceContent` memakai prop `content`, dan `Workspace` menggunakan `selectedContent` — sembari menjaga `components/product-gallery.tsx` (milik `/products`), `components/product-carousel-modal.tsx`, serta alias prop `product` tetap kompatibel.
   - **Batas keras non-destruktif**: nama tabel/kolom PostgreSQL (`unggahans`, `unggahan_products`, `unggahan_cart_products`, `unggahan_metrics`), proxy media `/photos/[...key]` & `/videos/[...key]`, serta endpoint eksternal agent `/api/agent/unggahan-metrics/*` **tidak** diganti namanya.

## Konsekuensi

- Operator memiliki kontrol penuh atas siklus hidup jadwal HP dan resolusi error tanpa perlu menyentuh database.
- Basis kode pada `/uploaded` dan `/content` selaras dengan istilah produk di [CONTEXT.md](../../CONTEXT.md) tanpa migrasi database destruktif dan tanpa memutus client/test yang ada.
- Indeks seluruh ADR dikelola terpusat di [docs/adr/README.md](README.md).
