# Upload Drive bertahap sebelum Register Content

Tanggal: 2026-10-22
Status: diterima; implementasi lokal, belum deploy

## Pembaruan keputusan

ADR-0056 memperluas tahap Simpan Register dengan reservasi kode dan CopyObject dari staging ke folder final. Pernyataan tanpa migrasi schema pada ADR ini berlaku untuk slice awal saja; perubahan folder menambah migration0061. Tidak ada download/upload client ulang, tetapi ada copy server-side. Recovery operasi promoting dan konsistensi retry edit masih release blocker; pengujian lokal bukan kesiapan produksi menyeluruh.

ADR-0065 (2026-11-09) memperluas dukungan ke folder carousel campuran: khusus folder baru, media disalin saat submit dan preview memakai endpoint owner/staff-gated; Add to Library memakai snapshot versi tersebut. Batas satu file dan transfer baru setelah Approve di bawah tetap berlaku untuk file tunggal/legacy, bukan folder baru.

ADR-0108 (2026-12-28) menghapus tombol Mulai Upload: penyalinan dimulai sendiri saat form dibuka. Dua tahap di server tidak berubah.

## Context
Add to Library sebelumnya men-download Drive, mengunggah media dan membuat Content pada satu submit (ADR-0043). User meminta Mulai Upload di preview pane, preview file storage, lalu registrasi terpisah. User memilih media ready tetap disimpan saat form ditutup.

## Keputusan
- POST import-media admin-only mentransfer satu file publik dari versi kiriman approved, tanpa mewajibkan metadata Register. GET read-only/no-store menampilkan status. Server mengambil URL dari revisi DB, bukan URL client.
- Ledger freelance_import_attempts existing memakai snapshot versioned staged-media-v1, media metadata dan object key server-owned. Tidak ada migrasi schema atau worker baru.
- ready belum menjadi Content. Simpan Register membawa attemptId dan metadata; transaksi memvalidasi ownership, versi, creator/PIC/brand/produk/tags, membuat Content dan menyambungkan submission/attempt secara atomic. Finalisasi tidak mengunduh/mengunggah lagi.
- Advisory lock per submission mencegah parallel stage; linkedContentId dan attempt completed membuat finalisasi idempotent. Sumber berubah menolak reuse/finalisasi stale.
- Gagal sebelum PUT boleh dicoba ulang. Hasil PUT/DB yang belum pasti diblokir, bukan dihapus/diulang otomatis. HEAD status bukan lease writer; remote PUT dapat menyelesaikan setelah client timeout. Legacy importing/unknown tidak ditafsir ulang sebagai ready.
- Menutup pane tidak menghapus objek atau membatalkan writer. ready/stale/unknown dipertahankan untuk resume/audit. Tidak ada TTL/janitor otomatis; prosedur operasional read-only dan batas retensi dijelaskan di deploy guide. Penghapusan produksi memerlukan resolusi terotorisasi tersendiri.
- Preview ready memakai proxy public photos/videos existing. Staging tidak menambah jaminan privasi. Batas anonymous Drive/format/size/timeout ADR-0043 tetap berlaku; tanpa OAuth/folder/konfirmasi bypass.

## Trade-off
Dua tahap memungkinkan preview sebelum registrasi dan transfer tidak terulang, dengan biaya storage untuk upload yang ditinggalkan. Tidak ada janji pemulihan otomatis bagi hasil uncertain. Source snapshot mengikat revisi submission, bukan menjamin isi file Drive eksternal tidak berubah sebelum download.

## Verifikasi
Tes service/route lokal memakai downloader/storage sintetis dan DB test disposable. Browser fixture membuktikan no POST saat open, explicit transfer, storage preview, reopen ready dan finalize terpisah. Live Google Drive/object storage dan deployment produksi belum diverifikasi. Lihat hasil pengujian sesi untuk batas browser/video dan screenshot.
