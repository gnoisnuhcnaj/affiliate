# Verifikasi Integrasi Buffer

Tanggal: 2026-10-11
Status: implementasi lokal + automated verification + functional/visual QC Chromium selesai; koneksi dan publikasi Buffer nyata belum diuji.

## Scope

Buffer berdampingan dengan PostNify di Account → Automate Tools. Scope yang disetujui adalah koneksi personal API key, organisasi eksplisit, mapping channel, dan publikasi sekarang ke Threads/Facebook Pages. Future-date UI, analytics, komentar otomatis, TikTok affiliate/keranjang/musik dan Shopee tetap di luar automation tahap ini.

API key yang dibagikan melalui chat tidak digunakan, tidak disalin ke env/source/tests, atau dikirim ke API. Pengguna disarankan revoke/rotate dan memasukkan pengganti langsung ke UI. Tidak ada publish live, commit, push atau deploy.

## Perubahan utama

- Adapter GraphQL Buffer memakai variables, status normalized, HTTP200 GraphQL error handling dan sanitized error; ID Buffer tidak dianggap native platform post ID.
- Dialog API key password → inspect organisasi tanpa simpan → pilih eksplisit → validasi ulang/save key terenkripsi. Config revision mencegah stale save; perubahan pemilik/organisasi dan clear diblokir saat stage Buffer belum settled.
- Provider routing berdasarkan Akun, bukan default deployment. Binding provider/channel/organisasi dipin pada claim, scope revision diperiksa sebelum claim. Reconciliation membaca provider/channel yang dipin meskipun akun telah di-relink.
- Attachment Content diteruskan berurutan sebagai public R2 HTTPS URL. Buffer mixed image/video dan multiple video ditolak jelas selama capability belum terverifikasi; tidak membuang slide diam-diam.
- Facebook Page memakai native Page ID/link yang dikonfirmasi operator; Threads menggunakan canonical channel profile URL. Disconnected/locked/mismatched channel tidak boleh publish.
- Hasil ambigu mutation/transport ditandai unknown, bukan retry otomatis. Stage completion dan Unggahan tercatat atomic, dengan provider post identity durable.
- Migration `0041_uneven_switch.sql` hanya ADD COLUMN, tanpa drop/rename data legacy. Backup sebelum deploy tetap wajib. Legacy stage provider null tetap PostNify.

## Automated verification

- Full suite terakhir setelah fix TikTok dan dialog Tools-first: **1.050 tests / 98 files PASS** (2026-10-11, dev server dihentikan graceful).
- TypeScript: PASS.
- ESLint: EXIT0, **0 errors / 80 warnings**.
- Production build: PASS.
- `git diff --check`: PASS.
- Test seams mencakup adapter fake HTTP, encrypted connection + stale saves, scope change in-flight, native Page identity, provider selection dan relink, media order/reel, uncertain GraphQL mutations, secret non-disclosure pada route, dan client-boundary graph.
- Tidak menjalankan DB tests/build bersamaan user-hosted dev server.

## Browser QC Chromium

Server port3000 PID47125, cwd project terverifikasi. Task space `Affiliate-QC` id1, ditutup melalui `finish({keep:[]})`: closedSpace true, p1 ditutup, unmanaged0.

1. Backend nyata `/api/automate-tools` merespons200 dengan kedua tool: PostNify device_grant dan Buffer api_key; CREDENTIALS_SECRET configured.
2. Kartu Buffer menampilkan logo yang berhasil dimuat. Dialog memakai password input dan tidak mengembalikan existing key.
3. Klik Simpan tanpa key: aria-invalid true, FieldError muncul, tombol tidak disabled, tidak ada request.
4. Inspect memakai interceptor browser dengan key dan organisasi **sintetis**. Save tanpa pilihan organisasi ditolak UI; tidak ada save request.
5. Pilih QC Team secara eksplisit lalu save sintetis: payload organizationId dan revision tepat, dialog menutup, card refetch/label berubah dan Ubah API key tersedia.
6. Buka ulang/close setelah mengetik: key dan organisasi kembali kosong. Tidak ada horizontal page overflow.
7. Pilih Buffer pada mapping Akun Threads, channel sintetis yang cocok handle tampil dan payload mapping provider=buffer benar. PUT diintercept browser; tidak memanggil backend mutation.
8. Setelah interceptor dipulihkan, backend masih `bufferSource:null`, **realBufferMappings:0**. Tidak ada credential/mapping nyata yang disimpan.
9. Screenshot `/tmp/affiliate-buffer-connect-qc.png` berhasil diambil dan diperiksa: form terbaca, layout/dialog normal, tombol dan close visible. File evidence lokal sementara, tidak dimasukkan ke commit sebagai media aplikasi.
10. Event yang terbaca pada akhir QC tidak memuat exceptionThrown; ini bukan klaim menyeluruh atas semua browser atau platform.

## QC lanjutan: Tools-first dan availability TikTok

- Dialog Not Connected sekarang mulai pada Pilih Tools, tanpa field akun atau request channel sebelum pilihan. Memilih Buffer membuka field akun; ganti tool mereset akun; tutup/buka mereset pilihan tool. FieldError muncul bila submit tanpa tool. Screenshot diperiksa, task space Affiliate-QC id3 ditutup semua tab.
- Content013 handle janxcxs hanya terdaftar pada Threads. Sebelum fix chip TikTok no-account tetapi panel Waiting; TiktokSourceRow memakai identityChosen saja. Shared availability kini mencakup TikTok dan dibawa pada initial Workspace payload.
- Browser setelah fix: Content013 TikTok **No Account**, Threads **Waiting**, tombol Post TikTok disabled. Content011 dengan Unggahan TikTok existing tetap **Completed**. Screenshot diperiksa, Affiliate-QC id4 ditutup semua tab. Tidak menyimpan/mengubah akun atau publikasi untuk diagnosis.
- Regression pure tests dan full suite terakhir lulus; tidak mengubah daftar platform tujuan antrean (TikTok tetap bukan target auto-post) hanya availability/status dan gate manual row.

## Belum terverifikasi live

- Tidak menggunakan personal key nyata: akses organisasi/channel Buffer dan izin publish user belum dikonfirmasi melalui API nyata.
- Tidak membuat postingan Threads/Facebook atau menguji download R2 oleh Buffer saat publish. Public URL TLS/lifetime harus benar sebelum publikasi live.
- Dataset lokal tidak memiliki Facebook account, sehingga UI Page confirmation belum diuji pada browser; regression tests memverifikasi Page identity rules.
- Safari/WebKit belum diuji.
- Analytics/future scheduling/komentar otomatis tidak diimplementasikan atau diklaim bekerja.

## Langkah penggunaan setelah rollout yang diminta user

Admin isi key pengganti di Buffer card, inspect, pilih organisasi, simpan; hubungkan channel akun dan periksa koneksi. Setelah itu pilih Content yang sesuai dan gunakan Auto Post untuk platform yang didukung. Pemeriksaan status manual mencatat hasil; tidak ada worker/cron yang diam-diam menjalankan monitoring. Live publish harus dilakukan operator atau atas persetujuan spesifik, bukan bagian QC ini.
