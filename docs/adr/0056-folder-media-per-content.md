# Folder media per Content

Tanggal: 2026-10-22
Status: implementasi lokal parsial; release ditahan untuk recovery finalisasi dan konsistensi retry edit; belum deploy

## Keputusan
User menyetujui satu prefix `contents/<kode-content>/` berisi foto/video campuran. Nama file `<kode>_<slot-awal>_<unique>.<ext>` mempertahankan identitas saat download; reorder hanya DB. Produk memakai ID stabil, screenshot prefix agent/screenshots. Staging sebelum kode ditentukan memakai staging/<operasi>/.

Key flat existing tetap dilayani catch-all photos/videos, tidak ada migrasi atau deletion objek produksi. URL encode per segmen, validator menolak traversal/encoded delimiter. Full key bukan basename disimpan DB dan dikembalikan ke agent/MCP.

Reservasi nomor memakai sequence monotonic dan ledger durable; user menerima gap nomor bila operasi gagal. Source/target terpin sebelum CopyObject; claim operasi memakai CAS, tidak memegang lock selama network. Copy memakai source ETag, target HEAD size/type diperiksa sebelum DB commit. Content dan completed ledger disimpan dalam transaction. PUT/copy/commit uncertain tidak memberi izin delete/retry baru. Upload baru terikat owner; cleanup multipart tidak boleh mengambil source yang sudah claimed.

## Checkpoint recovery lokal — 2026-10-22

Snapshot promosi kini memvalidasi key/identitas sumber dan menyimpan progres copy. Exception writer dapat dicoba ulang pada operasi yang sama: target yang cocok dipakai ulang tanpa copy baru; copy yang pernah dimulai tetapi target belum terlihat tetap memerlukan rekonsiliasi operator. Writer crash pada promoting tidak diambil alih otomatis. Source ETag berubah atau target mismatch ditolak. PATCH Content menggabungkan metadata/produk/tag/media dalam satu transaksi dan menahan penghapusan objek yang dilepas sampai cleanup berbasis referensi tersedia. Klaim ini bukan implementasi lease/fencing crash-recovery lengkap.

Checkpoint validasi: 1390 tes pada178 file lulus; build produksi dengan credential storage kosong berhasil, satu warning tracing folder data yang luas. Tidak ada network R2/Drive nyata atau deployment. Update setelah checkpoint tersebut: klaim idempotency lokal kini dibuat sebelum PUT foto pertama dan source staging foto deterministik per operation/slot; targeted tests lulus. Recovery crash/operator dan retry edit setelah copy uncertain belum lengkap. Validasi ulang setelah perubahan pre-PUT: 1390 tes/178 file lulus saat suite dijalankan tanpa build bersamaan; production build terbaru berhasil dengan satu warning tracing data. Tambahan assertion rollback PATCH juga lulus terfokus. Recovery crash/operator dan retry copy edit uncertain tetap belum lengkap; hasil ini tidak menghapus release blocker tersebut. Jangan menafsirkan suite/build lulus sebagai izin release.

## Batasan
Staging tidak dihapus otomatis setelah commit; consumed/claimed tetap untuk audit. Tidak ada TTL/janitor dan recovery otomatis untuk operasi promoting yang kehilangan respons. Edit media yang gagal setelah claim perlu pemeriksaan; jangan upload ulang buta. Prefix valid bukan authorization. Flat multipart in-flight lama memakai kompatibilitas existing; tidak ada klaim ownership historis yang tidak pernah dicatat.

## Validasi dan rollout
Migration0061 additive, tanpa backfill/perpindahan objek. Uji disposable DB, mock S3 dan route legacy/nested diperlukan; live R2/proxy/recovery harus dibuktikan terpisah sebelum readiness produksi. Backup sebelum schema rollout, deploy/push manual setelah diminta. Endpoint/tool screenshot tetap bernama sama; response filename sekarang full key nested, spec OpenAPI dan brief disinkronkan.
