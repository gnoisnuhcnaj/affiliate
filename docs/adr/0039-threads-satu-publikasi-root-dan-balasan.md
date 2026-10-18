# Threads satu publikasi root dan balasan

Tanggal: 2026-10-12
Status: diterima
Memperluas: ADR-0038

## Konteks

Test live Buffer membuktikan metadata.threads.thread menerbitkan root foto dan balasan sekaligus. User memilih menghilangkan Step Comment terpisah untuk Threads. Endpoint ini tidak mendukung menambahkan komentar pada post existing; menyamakan keduanya mengundang duplikasi root.

## Keputusan

- Threads satu langkah main. Buffer Auto menyertakan caption/media root dan satu balasan dari materi komentar tersimpan dengan Link Affiliate live. Snapshot claim menyimpan balasan/mode bundled sebelum network, bukan memakai draft terbaru ketika reconcile.
- Capability bundled Threads terpisah dari supportsComments. Provider tanpa kemampuan bundle menolak Auto Threads, bukan diam-diam mengirim root saja. Facebook tetap dua tahap, Shopee satu tahap dengan prasyarat keranjang.
- Accepted/sending bukan completed. Reconciliation membutuhkan sent, root permalink, dan dua teks thread cocok snapshot. Root-only, response ambigu, atau provider error pada bundle tetap perlu pemeriksaan, bukan retry yang dianggap aman.
- Satu Unggahan untuk satu Content/platform; actual caption/reply tersimpan saat completion atomic. URL reply terpisah tidak diinventarisasi jika provider tidak memberikannya.
- Comment stages legacy tetap histori; UI/overall Threads mengabaikannya sebagai pekerjaan tersisa. Main lama completed tidak dipublish ulang dan tidak mengklaim balasan pernah terkirim. Manual root tidak mengisi balasan dari draft hasil tebakan.
- Eksperimen one-shot Content013 selesai; mutation route mengembalikan410 tanpa credential/network. Catatan audit tetap ada; post lama maupun test tidak dihapus/digabung otomatis.

## Trade-off

Satu langkah mengikuti satu operasi publikasi provider, tetapi root dan balasan tidak dijamin transaksi atomic di jaringan sosial. Guard unknown mengorbankan kemudahan retry demi mencegah root duplicate. Readback thread metadata bukan permalink reply sendiri; tidak menjanjikan field yang API tidak menyediakan.

## Referensi

- https://developers.buffer.com/reference.md (ThreadsPostMetadataInput.thread, ThreadedPostInput)
- ../buffer-thread-test-2026-10-12.md (bukti live dua bagian terlihat)

## Verification

Fake GraphQL adapter, stage/status helpers, DB bundled reconciliation/partial unknown dan pinned-provider regressions; browser Workspace tetap wajib sebelum menyatakan selesai. Tidak publish real otomatis dalam regression checks.
