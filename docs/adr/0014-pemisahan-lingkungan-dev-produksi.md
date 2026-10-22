# Pemisahan lingkungan development dan produksi

Tanggal: 2026-08-31
Status: diterima

## Status terkini — 2026-10-22

`.env` laptop sudah diarahkan ke bucket `affiliate-development` dengan nama credential native OpenShip; database lokal tetap PGlite. Bucket produksi yang dipilih user adalah `affiliate-livougroup`; bucket lama telah dihapus oleh user. Batas izin token per bucket dan aktivasi konfigurasi OpenShip melalui deployment belum diverifikasi. Detail cutover terbaru ada di [deploy-openship](../deploy-openship.md). Temuan dan tindakan belum selesai di bawah adalah catatan historis tanggal ADR, bukan status provisioning saat ini. Backup/restore produksi tetap tidak boleh dianggap teruji tanpa bukti baru.

## Konteks

Saat website mulai dipakai staff, muncul kekhawatiran yang masuk akal: development
terus dilakukan di laptop, lalu di-push ke GitHub dan openship men-deploy otomatis.
Kalau dua lingkungan itu berbagi sumber daya, pekerjaan development bisa merusak data
yang sedang dipakai staff.

Pemeriksaan terhadap kondisi repo menemukan tiga celah nyata:

1. **Bucket object storage dipakai bersama.** `S3_BUCKET` di `.env` lokal bernilai
   `affiliate-product` — nama yang sama dengan yang tercantum untuk produksi di
   `docs/deploy-openship.md`. Karena `deletePhoto()` (`lib/r2.ts`) menghapus objek
   berdasarkan key, menghapus satu Content di laptop berpotensi menghapus aset asli
   milik staff. Objeknya cuma satu; yang membedakan kedua lingkungan hanya baris
   database. Tidak ada mekanisme undo.
2. **Migrasi berjalan otomatis tanpa konfirmasi.** `db/index.ts` memanggil
   `migrateNodePg` setiap kali app start, dan `scripts/create-staff.ts` melakukan hal
   yang sama pada jalur `--env prod`. File migrasi dibuat oleh `pnpm db:generate`
   dari database PGlite lokal yang kosong, sehingga perubahan pada `db/schema.ts`
   dapat menghasilkan `DROP TABLE` atau `DROP COLUMN` — yang lalu langsung tereksekusi
   di data staff. Riwayat repo memang memuat 17 statement destruktif semacam itu.
3. **Tidak ada backup produksi.** `scripts/backup-postgres.sh` sudah tersedia, tetapi
   cron-nya belum pernah terpasang, jadi belum ada satu pun salinan data.

Selain itu, pre-commit hook yang ada ternyata **tidak pernah memeriksa file migrasi**:
pencocokannya memakai regex `/schema|migration/i` terhadap *path*, sedangkan
`drizzle/0027_hot_bloodstrike.sql` tidak mengandung kedua kata itu. Jadi perlindungan
yang dikira sudah ada sebenarnya tidak aktif.

Yang sudah aman sejak awal dan tidak perlu diubah: pemilihan driver database di
`db/index.ts` sudah memisahkan PGlite lokal dari Postgres produksi berdasarkan ada
tidaknya `DATABASE_URL`, `data/` sudah di-`.gitignore`, dan `.env` lokal tidak berisi
`DATABASE_URL`.

## Keputusan

1. **Bucket dev wajib terpisah dari bucket produksi.** Satu bucket khusus development,
   dengan kredensial API sendiri. Isolasi dilakukan murni lewat env `S3_*` — tanpa
   perubahan kode.
2. **Pre-commit memblokir SQL destruktif di migrasi.** Detector murni di
   `lib/migration-safety.ts` memindai `drizzle/*.sql` dan memblokir commit yang
   mengandung `DROP TABLE`, `DROP COLUMN`, atau `TRUNCATE`. Escape hatch
   `SKIP_MIGRATION_GUARD=1` tersedia setelah operator melakukan backup.
3. **Backup otomatis dipasang di VPS** lewat `scripts/setup-backup-cron.sh`, retensi
   7 hari.
4. **Branch release terpisah tidak dibuat.** Hanya satu orang yang melakukan deploy,
   sehingga menambah branch baru akan menambah satu langkah lagi yang bisa
   terlupakan. Keputusan ini bisa ditinjau ulang bila jumlah orang yang deploy
   bertambah.

## Konsekuensi

- Mengganti bucket membuat foto lama di database lokal 404, karena filenya masih di
  bucket lama. Ini diterima: data lokal bersifat disposable. Pemulihannya cukup
  `pnpm tsx scripts/reset-local-db.ts` lalu `pnpm seed:demo`.
- Guard migrasi akan memblokir commit sah sesekali — setiap kali penghapusan
  memang disengaja. Ini disengaja: biayanya satu perintah env tambahan, jauh lebih
  kecil daripada kehilangan data staff.
- Backup harian menyimpan dump di VPS itu sendiri. Kalau VPS hilang, backup hilang
  bersama dia. Untuk sekarang ini diterima karena object storage menyimpan aset
  terpisah; `S3_BACKUP_BUCKET` di script sudah disiapkan bila nanti perlu mirror.

## Yang belum selesai

- Bucket dev belum dibuat (menunggu kredensial dari user).
- Cron backup belum dipasang di VPS — harus dijalankan di sana, bukan di laptop.
- Belum diverifikasi apa `S3_BUCKET` di dashboard openship benar-benar sama dengan
  nilai lokal. `.env.production` hanya berisi `AGENT_API_KEY`, jadi semua `S3_*`
  produksi hidup di dashboard dan tidak bisa diperiksa dari repo.
