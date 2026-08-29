# Forensik korupsi PGlite — 2026-08-30

Status: selesai diinvestigasi. **Akar pasti tidak bisa ditentukan** dari sisa data
(PGlite abort di bootstrap sebelum query apa pun jalan), tapi sebagian besar kandidat
berhasil disingkirkan. Dokumen ini mencegah investigasi yang sama diulang dari nol.

## Gejala

```
Failed query: CREATE SCHEMA IF NOT EXISTS "drizzle"
at createDb (db/index.ts:39:3)
```
`CREATE SCHEMA` hanyalah statement migrasi pertama — korban pertama, bukan penyebab.

## Diagnosa

Membuka salinan `data/pg` (tidak menyentuh aslinya) → `Aborted()`. Kontrol:

```
salinan data/pg     → Aborted()
direktori sehat     → OK
direktori kosong    → OK
```

PGlite abort saat bootstrap. Semua query gagal, termasuk `SELECT 1` dan
`SELECT count(*) FROM pg_class`. **Data tidak terselamatkan.**

## Hipotesis yang DISINGKIRKAN lewat eksperimen

Semua diuji di direktori /tmp, tidak menyentuh `data/pg`:

| Hipotesis | Hasil |
|---|---|
| Test suite (Vitest) memicu | Bukan — semua test pakai `new PGlite()` tanpa arg = in-memory |
| Kill -9 saat menulis | Tidak mereproduksi; direktori tetap SEHAT setelah dibuka ulang |
| Dua PROSES menulis bersamaan | Tidak mereproduksi; PGlite punya lock, 25 baris tersimpan |
| Instance lama + baru overlap (split-brain) | Tidak mereproduksi; 2 baris tersimpan, SEHAT |
| Kerusakan di WAL replay | Bukan — menghapus `pg_wal` mengubah pesan error, bukan menyembuhkan |
| File hilang / truncated | Tidak ada — 1071 file, semua ukuran heap kelipatan 8192 |
| Bug kode migrasi | Bukan — 28 migrasi jalan sempurna di DB baru (18 tabel publik) |
| File 0-byte di `global/` | Red herring — direktori SEHAT punya 201 file 0-byte |
| Upgrade versi PGlite | Bukan — tidak ada upgrade antara 28–29 Agu (masih 0.5.5) |

## Bukti forensik yang tersisa

```
pg_control (checkpoint terakhir)   2026-08-29 13:40:31
pg_wal + file heap terakhir        2026-08-29 15:20:xx
postmaster.pid                     2026-08-30 00:57  (dibuat dev server yg gagal start)
```

Ada ~1 jam 40 menit tulisan yang **tidak pernah ter-checkpoint**. Saat dibuka ulang,
PGlite gagal rekonsiliasi lalu abort. Ini konsisten dengan proses mati sebelum sempat
checkpoint — tapi eksperimen kill -9 tidak berhasil mereproduksinya, jadi pemicu
eksternal (sleep-wake laptop, force quit, OOM) lebih mungkin daripada bug kode.

## Korelasi dengan riwayat perbaikan

```
15–22 Agu  13 korupsi
36ab407 (16 Agu 01:44) "dev singleton fix"     → globalThis guard
1676cab (22 Agu 13:09) "memoize the promise"   → guard diperkuat
22–30 Agu  8 hari BERSIH        ← guard bekerja
30 Agu     korupsi lagi
```

Guard di `db/index.ts` menyembuhkan pola lama (13x dalam 8 hari → 8 hari bersih).
Kejadian 30 Agu kemungkinan besar pemicu eksternal, bukan regresi kode.

## Backup tidak menolong

`data/app.db` (SQLite, 15 Agu) hampir kosong dan masih memakai skema lama:
`accounts: 0`, `postings: 0`, `hunts: 0`, `activity_log: 0`, plus tabel `collections`
& `photos` yang sudah dihapus ADR-0012. Restore = mundur 2 minggu ke skema usang,
lebih buruk dari kondisi sekarang (`data/pg` sudah 28 migrasi).

## Yang tersedia untuk recovery

- `scripts/restore-from-sqlite-backup.ts` — tidak disarankan (lihat atas).
- Reset bersih: pindahkan `data/pg` → `data/pg.corrupt-<tgl>`, restart dev server,
  auto-migrate membuat ulang skema kosong. Data lokal hilang; produksi aman.

## Pencegahan yang belum ada

1. Tidak ada guard yang mencegah dua *proses* membuka `data/pg` — yang ada hanya
   guard dua *instance dalam satu proses* (`globalThis`).
2. Cron backup tidak terpasang (`crontab` kosong) meski `scripts/setup-backup-cron.sh`
   dan `scripts/backup-postgres.sh` sudah ada.
3. PGlite lewat TCP (`@electric-sql/pglite-socket`) akan membuat multi-proses jadi
   non-issue sekaligus menurunkan risiko korupsi.
