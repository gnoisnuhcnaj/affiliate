# Kalender penjadwalan per Akun tujuan

Tanggal: 2026-11-01
Status: diterima
Menggantikan sebagian: ADR-0038 butir 3 (publish-now / future-date di luar scope)

## Konteks

Operator ingin klik Auto Post untuk melihat kalender Akun tujuan, memilih tanggal dan jam WIB, lalu menjadwalkan Content. Tidak ada pilihan Posting sekarang. Kalender gabungan semua Akun menyulitkan pemilihan slot dan berpotensi membuat operator mengira jadwal Akun lain adalah jadwal Akun tujuan.

## Keputusan

1. Auto Post membuka dialog Kalender Akun Tujuan. Tanggal/jam masa depan wajib; request tanpa jadwal valid ditolak, bukan dikonversi menjadi publish-now.
2. Buffer memakai `schedulingType: automatic`, `mode: customScheduled`, dan `dueAt` UTC. PostNify menerima instant jadwal yang sama lewat adapter existing. Provider menangani eksekusi terbit; aplikasi tidak menambahkan browser timer atau cron publish.
3. Jadwal disimpan pada tahap publikasi sebelum mutation provider, bersama binding tujuan existing. Waktu yang diminta berbeda dari waktu submit dan waktu terbit sebenarnya. Terjadwal tidak membuat Unggahan; readback provider tetap harus membuktikan publikasi dan URL, termasuk balasan Threads.
4. Kalender membaca jadwal yang dibuat melalui aplikasi dan dibatasi satu bulan WIB serta Akun tujuan yang diturunkan server dari antrean terpilih. Jadwal Akun lain, platform lain, atau koneksi Buffer lain tidak dicampur. Kalender ini bukan sinkronisasi penuh semua post yang dibuat langsung di Buffer.
5. Stage `progress` dengan jadwal menampilkan Terjadwal beserta tanggal/jam, bukan Uploading terus-menerus. Status hasil tidak pasti tetap dipertahankan; respons hilang bukan alasan untuk retry otomatis.
6. Scope awal hanya melihat dan menambahkan jadwal. Memindah, membatalkan, dan mengimpor jadwal yang dibuat langsung di Buffer belum termasuk. Manual reporting tetap mencatat hasil yang sudah tayang.

## Trade-off

- Eksekusi di provider tidak bergantung browser operator atau worker publish lokal, tetapi penerimaan jadwal bukan jaminan post berhasil tayang; reconciliation tetap diperlukan.
- Local calendar sederhana dan dapat menampilkan identitas Content dengan tepat, tetapi tidak mengetahui post yang dibuat di dashboard Buffer. Batas ini disebutkan di dialog.
- Status tahap existing tetap kompatibel dengan histori; tanggal jadwal menjadi fakta tambahan, bukan penggantian waktu terbit historis.

## Referensi kontrak

- https://developers.buffer.com/examples/create-scheduled-post.html
- https://developers.buffer.com/guides/posts-and-scheduling.html

## Batas verifikasi

Contract tests memakai provider palsu dan database test terisolasi. Browser fixture membuktikan komponen/validasi/layout, bukan autentikasi aplikasi, penerimaan jadwal Buffer nyata, atau publikasi pada jam yang dijanjikan. Migrasi produksi memerlukan backup dan proses deploy resmi; tidak ada perubahan data/provider produksi sebagai bagian implementasi lokal ini.
