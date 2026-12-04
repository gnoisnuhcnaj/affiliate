# Format pills dan link per slide Creator

Tanggal: 2026-11-09
Status: diterima; implementasi lokal, belum deploy

## Konteks

Setelah rancangan folder ADR-0065, user memilih input link langsung per media agar tidak perlu Google Drive API key atau penomoran nama file. Pilihan terakhir adalah format eksplisit, bukan deteksi jumlah link tanpa kontrol format.

## Pembaruan format otomatis (2026-11-10)

Permintaan terbaru mengganti pilihan manual dengan deteksi otomatis. Form aktif dimulai satu field + Tambah Media; setelah probe satu foto=Single Photo, satu video=Reel, lebih dari satu field=Carousel (Kirim tetap menunggu seluruh field valid). Format menjadi label read-only, bukan pill pilihan. Hapus hingga satu media mengembalikan format sesuai jenis yang tersisa. Request memakai mediaFormat:auto; server membaca signature setiap sumber, bukan mempercayai label client. Inline pemeriksaan memakai scope auto yang stabil sehingga menambah/menghapus slide lain tidak mengulang link valid. Pilihan manual di bawah adalah histori/kompatibilitas komponen, bukan alur portal aktif. Source-only submit, GDrive preview, partial revisions dan transfer Add to Library tidak berubah.

## Keputusan

- Form Creator Space memakai BEUI Tabs existing `components/motion/tabs.tsx`, variant pill, berlabel Single Photo, Reel, Carousel sesuai label Content. Tidak menginstal ulang atau menimpa Tabs/theme global.
- Single Photo dan Reel membuka tepat satu field link file publik. Carousel langsung memiliki dua slide dan dapat ditambah sampai 20; campuran foto/video diizinkan. Slide pertama adalah cover. Slide boleh dihapus selama minimal dua dipertahankan; nomor mengikuti posisi field.
- Format dipilih Creator, namun server memvalidasi signature media: Single Photo hanya foto, Reel hanya video, Carousel dua atau lebih foto/video. Library tetap derive jenis dari media aktual.
- Pemeriksaan per-field dimulai setelah input diam 700ms melalui POST authenticated `/api/creator-space/submissions/validate-link`: canonical URL, duplicate lintas kiriman, public64byte probe dan jenis sesuai pilihan, tanpa upload/storage write. Edit hanya mengecualikan submission milik Creator. Loading/centang hijau/tanda seru error mengadaptasi BEUI TodoStatusIcon dan tampil di addon kanan dalam InputGroup; centang berarti link diperiksa, bukan media tersimpan. Error tampil satu baris, kegagalan verifikasi umum dipersingkat menjadi “Periksa link dan akses publik.” Perubahan link/format/slide membatalkan request lama dan menghapus status sukses lama; tombol Periksa ulang tidak ditampilkan. Pergantian format mengosongkan field agar link format sebelumnya tidak terbawa. Sesuai permintaan lanjutan user, Kirim disabled sampai Brand terisi dan seluruh link valid; ini pengecualian khusus form ini dari aturan submit-clickable global. Pemeriksaan independen per canonical URL+format+owner: mengubah slide lain tidak mereset centang/request sumber yang tetap sama. Loading memakai CSS rotation terpisah dari animasi check untuk menghindari retarget Motion saat rerender. Server submit tetap memvalidasi ulang.
- Link kosong/folder/duplikat ditolak; urutan input adalah urutan slide. Nama file bebas, tidak memakai aturan NN-. Tidak ada API key/OAuth/listing folder di jalur form baru.
- Koreksi lifecycle 2026-11-10: Kirim hanya menyimpan manifest `creator-space-links-v1` berisi sumber file pertama, daftar ID/link berurutan, jenis dan metadata probe; tidak download penuh, tidak membutuhkan konfigurasi storage dan tidak membuat receipt upload. Preview Creator Space selalu iframe Google Drive per slide seperti sebelumnya. Snapshot daftar link bukan snapshot bytes: file Drive bisa berubah sebelum import. Copied snapshot v1/v2 hasil implementasi sebelumnya tetap terbaca tanpa cleanup otomatis.
- Hak Add to Library (pembaruan 2026-11-12): memerlukan Manage Creator Space serta minimal Edit Content pada UI, POST import-media dan POST register-content. Edit Creator Space tetap boleh review/diskusi tetapi bukan import. GET status import tetap read-only View.
- Download penuh dan upload storage hanya melalui Add to Library → Mulai Upload pada versi approved. Attempt mencatat source manifest dan hasil ordered staging terpisah, progres/uncertainty dipertahankan; Simpan Register mempromosikan seluruh slide secara atomic tanpa download ulang. Legacy payload driveUrl tetap kompatibel.
- Edit dan Kirim revisi memuat seluruh link serta format versi terakhir, bukan hanya cover. Creator cukup mengganti slide yang perlu diperbaiki. Kirim revisi wajib mengubah minimal satu canonical link atau urutan; server menolak susunan ID yang identik walaupun metadata probe berubah. Versi baru tetap menyimpan seluruh susunan, versi lama tidak berubah. Penanda Diubah pada form/preview membandingkan file ID per posisi dengan versi sebelumnya. Revisi harus memakai file Drive baru/link baru; menimpa bytes pada ID lama tidak dapat mempertahankan preview lama. Approve tetap untuk satu carousel utuh. Tidak ada migration tambahan selain nullable snapshot migration0069 yang sudah disiapkan.

## Konsekuensi

Creator harus menyalin tiap link, tetapi tidak perlu menyiapkan nama file atau konfigurasi Google. Submit hanya bounded probe dan simpan metadata. Transfer server/storage baru pada Add to Library; failed/unknown receipts dari percobaan sebelumnya tidak dihapus atau diulang otomatis. Jalur folder optional existing tidak menjadi kebutuhan aplikasi atau syarat release form baru.

## Verifikasi

Test komponen BEUI asli dan form submit, validasi urutan/count/duplicate, route payload dan upload snapshot sintetis lulus pada pengujian terpilih. Browser fixture portal asli memverifikasi pilih Carousel, dua field awal, tambah slide3, kembali Reel menjadi satu field, tanpa horizontal overflow; screenshot diperiksa dan task Affiliate-QC ditutup. Acceptance authenticated aplikasi, media Drive/storage nyata, full suite/build dan deploy belum diklaim teruji.
