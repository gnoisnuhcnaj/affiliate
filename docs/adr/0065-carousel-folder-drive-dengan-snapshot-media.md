# Carousel folder Drive dengan snapshot media

Tanggal: 2026-11-09
Status: diterima; implementasi lokal dan regression test terpilih lulus, belum diverifikasi Drive/storage end-to-end atau deploy

## Pembaruan

ADR-0066 menggantikan input folder sebagai alur form aktif dengan pilihan format BEUI pill dan link file per slide. Jalur baru tidak memerlukan API key atau penamaan NN-. Snapshot, histori, receipt dan impor media tetap dipakai; dukungan folder v1 tetap kompatibel untuk data/payload existing.

## Konteks

Creator dapat mengirim carousel campuran foto/video yang disimpan dalam satu folder Google Drive. Urutan tidak boleh ditebak dari urutan respons Drive atau dipisahkan berdasarkan jenis media. Isi folder dapat diganti setelah review, sehingga daftar ID saja tidak cukup menjamin media yang direview tetap sama.

ADR ini memperluas ADR-0045/0063 serta menggantikan secara terbatas batas satu-file/tahap download pada ADR-0055 **untuk kiriman folder baru saja**. Alur file tunggal dan histori legacy tetap kompatibel.

## Keputusan

- Satu input menerima link file atau folder HTTPS Drive. File tunggal memakai jalur existing. Folder hanya membaca anak langsung; subfolder/dokumen non-media diabaikan dengan keterangan UI, format image/video yang tidak didukung ditolak, tidak dilewati diam-diam.
- Setiap media folder wajib berawalan `NN-`, dua digit ASCII, mulai `01-` berurutan tanpa celah/duplikat. Sufiks bebas, termasuk tanpa kata khusus. Tidak ada auto-rename/reorder. Batas operasional awal 2–20 media; foto 10 MiB dan video 500 MiB mengikuti importer existing.
- Pembacaan daftar memakai Google Drive API resmi dengan `GOOGLE_DRIVE_API_KEY` server-only, dibatasi ke Drive API. Tidak ada scraping, OAuth pemilik, atau fallback yang melewati akses publik. Pagination lengkap, timeout, dan ukuran respons dibatasi; daftar parsial ditolak.
- Creator membaca folder dan memeriksa preview sebelum Kirim. Inspect autentikasi portal dan probe tiap media, tanpa write storage. Submit tetap mengulang validasi server; manifest client tidak dipercaya.
- Saat submit folder, server mengunduh media secara berurutan, memvalidasi signature/size dan checksum Drive bila tersedia, lalu menyalin ke object storage. Snapshot versi mengikat nama/Drive ID/urutan/jenis/ukuran/key immutable. Listing diperiksa ulang setelah copy untuk menolak folder yang berubah di tengah proses. Snapshot lengkap baru diikat ke revisi dalam transaksi; tidak ada kiriman sukses parsial.
- Ledger staging dicatat sebelum PUT. Hasil upload/HEAD/DB yang ambigu tidak dihapus atau dicoba ulang secara buta. Snapshot dan orphan akibat kegagalan dipertahankan untuk pemeriksaan; tidak ada janitor otomatis. Kehilangan respons submit memerlukan readback, bukan klaim exactly-once.
- Edit terbaru mengganti snapshot versi terbaru yang sama; Kirim revisi menambah versi. Versi lebih lama tidak berubah. Dedupe mencakup folder dan ID file anggota lintas histori serta file tunggal existing; konflik tidak mengungkap kiriman lain.
- API detail mengembalikan metadata preview dan URL slot/revisi, bukan key bucket. Baca snapshot memerlukan portal owner atau staff Creator Space View dan memakai private/no-store; video meneruskan Range. Proxy photos/videos publik existing tidak dipakai sebagai URL preview portal snapshot ini. Kebijakan bucket publik yang sudah ada tidak diubah: gate aplikasi bukan janji object storage private terhadap pihak yang memiliki URL/key.
- Add to Library memakai snapshot yang sama, bukan mengunduh ulang folder live. Reservasi/promotion memakai ledger ordered keys existing; cover dan slide 2..N dibuat atomic, mempertahankan foto/video dan urutannya. Snapshot ready belum merupakan Content. Permission, expected revision, idempotency, dan uncertainty guards tetap berlaku.

## Trade-off

Copy saat submit membutuhkan bandwidth/storage lebih awal dan request lebih lama dibanding snapshot daftar ID. Keuntungannya: review dan impor memakai bytes yang sama meskipun folder Drive berubah/hilang. Maksimal 20 video tidak berarti 10 GiB upload pasti selesai dalam satu request; reverse proxy/runtime timeout dan kapasitas storage perlu diuji sebelum release. Worker/resumable snapshot dapat menjadi pengembangan berikutnya, bukan klaim implementasi ini.

## Verifikasi

Verifikasi lokal 2026-11-09: gabungan 96 test pada 22 file lulus, TypeScript dan diff-check lulus. Integration test DB disposable mencakup binding receipt, dedupe, histori versi, video cover + foto slide, snapshot stale, registrasi idempotent tanpa redownload. Browser fixture komponen asli memverifikasi navigasi carousel dan dialog Baca folder; screenshot diperiksa dan tab QC ditutup. Unit/integration test memakai network dan storage sintetis serta DB test disposable. Live Drive folder dengan API key nyata, upload storage development, browser authenticated penuh, recovery uncertain, dan deployment/migrasi produksi belum dibuktikan. Lihat work state/pengujian sesi untuk hasil aktual; jangan menyimpulkan produksi siap dari dokumen ini.
