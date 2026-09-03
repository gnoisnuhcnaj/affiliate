# 01 — Skema, konstanta, dan migration

Status: resolved

**What to build:** tiga nilai metode creation didefinisikan sebagai konstanta di
`lib/photos.ts` (mengikuti pola `JENIS_LABELS`), lalu `contents` mendapat kolom
`creation_method` yang **nullable** melalui migration Drizzle baru yang murni
aditif. Tidak ada backfill — baris lama tetap NULL. Validasi nilai diterima
hanya yang ada di konstanta; nilai di luar itu ditolak.

**Blocked by:** None — can start immediately

- [x] `CREATION_METHODS` + `CREATION_METHOD_LABELS` di `lib/photos.ts`, beserta type-nya
- [x] Helper validasi: menerima string, mengembalikan nilai valid atau null
- [x] Kolom `creation_method` di `db/schema.ts` (nullable, tanpa default)
- [x] Migration baru aditif; `pnpm db:generate` menghasilkan 1 ALTER TABLE
- [x] Tidak ada backfill; baris lama terbaca NULL tanpa error
- [x] Tes: nilai valid diterima, nilai asing ditolak, NULL tidak dianggap error saat dibaca

## Catatan

Migration: `drizzle/0029_busy_hairball.sql` — satu baris:

```sql
ALTER TABLE "contents" ADD COLUMN "creation_method" text;
```

Nullable, tanpa default, tanpa backfill. Journal ikut ter-update (30 entri).

**PGlite lokal tidak auto-migrate saat dev server sudah berjalan** — migration
hanya dijalankan pada start (`db/index.ts`). Kode yang membaca kolom baru akan
500 sampai dev server di-restart. Bukan bug kode; terbukti dengan mengembalikan
`lib/api-library.ts` ke HEAD dan 500 tetap terjadi.

## Answer

Kolom terbaca `is_nullable: YES` di DB dev setelah restart. Pembaca men-narrow
lewat `parseCreationMethod` (bukan cast) supaya `text()` yang hanya tahu
`string` tetap memberi union type ke konsumen; nilai tak dikenal turun jadi
`null` ("Belum diisi"), tidak melempar.
