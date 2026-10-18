# Sync Metrik Uploaded

## Implementasi

- Ikon Sync tunggal dan pilihan massal memanggil endpoint per Unggahan; massal maksimal dua request concurrent, tidak otomatis retry POST. Menutup browser tidak menjamin baris yang belum dikirim akan diproses.
- Buffer memakai ID post/channel/organisasi yang dipin pada Unggahan. Perubahan mapping Akun tidak mengalihkan pembacaan histori. Scope credential organisasi harus cocok. Query read-only, tanpa publish/recovery/import.
- Claim dua menit disimpan sebelum network; completion memeriksa token sebelum menambah snapshot. Snapshot/latest metrics/Success atomic. Fail hanya memperbarui metadata attempt, angka/history sukses tetap ada.
- Timestamp attempt dan Success/Fail tampil di kolom Update Terakhir existing; queued Hermes = Menunggu. Tooltip memisahkan waktu attempt dari waktu data provider. Legacy null tidak ditebak Success.
- Source snapshot Buffer eksplisit; raw type/name/unit/value dan provider freshness disimpan. Tabel numeric saat ini menampilkan hanya unit `count`, mempertahankan nama type (reactions tidak dianggap likes). Unit lain disimpan pada provenance namun tidak disajikan sebagai count. Missing bukan nol; commerce manual dipertahankan.
- Input commerce dan snapshot diserialkan dengan lock transaction per Unggahan agar concurrent sync tidak menghapus commerce. Snapshot agent queued mencatat Success saat tersimpan; payload Hermes unchanged, belum ada laporan Fail Hermes. Late agent report untuk Buffer ditolak.
- Endpoint bulk lama khusus antrean Hermes menolak pilihan Buffer agar tidak mencatat false queued; UI memakai single-item endpoint untuk semua pilihan.

## Migration

0043_classy_green_goblin.sql hanya ADD nullable metadata attempt dan provenance. Backup sebelum production rollout. Auto-migration berjalan saat startup: dev wajib restart graceful sebelum QC agar SELECT kolom baru tidak gagal. Jangan buka data/pg dari proses kedua.

## Verifikasi saat implementasi

- TypeScript PASS.
- Focused suite 20 tests / 3 files PASS: Sync success persistence, fail/unavailable preservation, zero, overlapping click, late token, concurrent commerce, Hermes queued; existing metrics and Buffer readback regressions.
- Lint touched files: 0 errors / 2 existing effect warnings pada UnggahanPanel. Diff check PASS.
- pnpm executable tidak tersedia pada shell session; memakai executable package lokal dengan node, tidak install dependencies baru.
- Browser Affiliate-QC dibuka lalu seluruh tab ditutup. Table belum dapat diverifikasi: API daftar Unggahan HTTP500 setelah schema edit sementara dev belum restart/migration. Full suite/build dan browser functional/visual QC masih PENDING; tidak mengklaim fitur selesai.
- Tidak ada request Buffer live, perubahan credential, posting baru, production mutation, commit/push/deploy.
