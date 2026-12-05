# ADR-0080: Upload Awal TikTok Organik, Review Kesiapan Keranjang Akun, dan Antrean Pasang Keranjang Tertunda

Tanggal: 2026-12-05
Status: diterima

## Konteks

Dalam praktik operasional affiliate TikTok, video baru sengaja diunggah **tanpa keranjang produk** pada hari pertama agar algoritma organik mendorong jangkauan terlebih dahulu. Pemasangan keranjang kuning baru dilakukan beberapa hari kemudian setelah performa video terlihat. Selain itu, tidak semua akun TikTok di registry sudah memenuhi syarat fitur keranjang affiliate sehingga tim perlu meninjau kesiapan setiap akun secara eksplisit di halaman `/accounts` sebelum menjadwalkan pemasangan keranjang.

Sementara itu, Shopee tetap mengikuti aturan berbeda: keranjang produk Shopee adalah prasyarat keras pada saat Postingan Utama diunggah ([ADR-0026](0026-shopee-satu-tahap-keranjang-jadi-prasyarat.md)).

## Keputusan

1. **Review Kesiapan Keranjang TikTok di Registry Akun (`accounts.tiktok_cart_status`):**
   - Migrasi aditif `0099_mobile_cart_and_device_telemetry.sql` menambahkan kolom `tiktok_cart_status` (`'unreviewed' | 'not_ready' | 'ready'`, default `'unreviewed'`), `tiktok_cart_reviewed_at`, dan `tiktok_cart_review_note` pada tabel `accounts`.
   - Halaman `/accounts` (dialog edit & tabel registry) menampilkan badge dan kontrol review khusus akun TikTok: **Belum Direview**, **Belum Siap Keranjang**, dan **Siap Keranjang**.
2. **Upload Awal TikTok Mobile MCP 100% Organik (Tanpa Keranjang):**
   - Driver eksekusi TikTok pada Windows Connector (`connector/core/mobile-platform-uploader.ts`) memposting video awal secara organik tanpa menekan alur tambah keranjang.
   - Aturan Shopee pada [ADR-0026](0026-shopee-satu-tahap-keranjang-jadi-prasyarat.md) tetap dipertahankan utuh (keranjang produk tetap melekat saat upload awal Shopee).
3. **Antrean Pasang Keranjang TikTok Tertunda (`tiktok_cart_jobs`):**
   - Tabel `tiktok_cart_jobs` menyimpan jadwal pemasangan keranjang susulan untuk baris `unggahans` TikTok yang sudah tayang namun produk keranjangnya belum lengkap (`unggahan_cart_products`), termasuk dukungan multi-produk dalam satu brand yang sama per video (`product_ids_json`).
   - API `/api/auto-schedule/tiktok-cart` dan sheet **Antrean Keranjang TikTok** (dapat diakses dari `/content` dan `/uploaded`) menampilkan seluruh video TikTok yang belum dikeranjangin lengkap beserta status kesiapan akun, melarang penjadwalan untuk akun yang belum berstatus **Siap Keranjang**, dan menghormati blok jadwal HP ([ADR-0081](0081-blok-sesi-akun-1-jam-missed-window-guard-dan-otonomi-farm-hp.md)).
   - Runner Mobile MCP (`POST /api/internal-mobile-upload/jobs`) mengklaim dan mengeksekusi job bertipe `tiktok_cart` melalui alur edit video TikTok di HP terikat (`Edit video → Tambah tautan produk → Produk → Simpan`), lalu menandai `unggahan_cart_products` dan `unggahans.cart_confirmed` saat berhasil, atau mengambil **Failure Screenshot** saat gagal/`unknown`.

## Konsekuensi

- Strategi organik TikTok berjalan alami tanpa bentrok dengan aturan keranjang wajib Shopee.
- Akun TikTok baru yang belum direview tidak dapat dijadwalkan pasang keranjang secara tidak sengaja.
- Operator memiliki satu daftar khusus untuk memantau video TikTok mana yang belum dikeranjangin, mana yang sudah siap dijadwalkan, dan mana yang sedang/gagal diproses oleh HP.
