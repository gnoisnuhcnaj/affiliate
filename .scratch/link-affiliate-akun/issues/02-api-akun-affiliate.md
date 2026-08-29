# 02 — API Akun Affiliate CRUD

Status: superseded (2026-08-30) — ADR-0009
Blocked by: 01

## Tujuan

CRUD Akun Affiliate via REST, pola sama dengan `/api/accounts` (Akun Threads).

## Pekerjaan

- `app/api/affiliate-accounts/route.ts`: GET (list, desc createdAt), POST (nama + platform wajib; validasi platform enum; notes opsional). POST pakai `requireAuth`.
- `app/api/affiliate-accounts/[id]/route.ts`: PATCH (rename, status pause/active, notes), DELETE.
- **DELETE cascade**: hapus akun → link-linknya di semua produk ikut hilang (FK onDelete cascade dari 01). Response DELETE menyertakan jumlah link yang ikut terhapus (untuk pesan AlertDialog UI di tiket 04): hitung dulu `count(*)` dari `product_affiliate_links where affiliateAccountId = id`.
- Dedupe nama akun afiliasi: tidak wajib unik global, tapi tolak duplikat case-insensitive (name, platform) dengan 409 — konsisten pola dedupe produk.

## Tests

- `tests/api-affiliate-accounts.test.ts`: create/list/patch/delete; delete mengembalikan count link terhapus; duplikat (name+platform) → 409.

## Acceptance

- Endpoint hidup di dev server; `pnpm test` hijau.
- Bukan API agent → TIDAK masuk openapi.json (spec docs hanya untuk API agent).

## Comments

- Tidak pernah dikerjakan dan tidak perlu: ADR-0009 melebur Akun Affiliate ke registry
  `accounts`, sehingga CRUD-nya ditangani `/api/accounts` (filter platform shopee/tiktok).
  Endpoint terpisah `/api/affiliate-accounts` malah sudah dihapus bersama migrasi 0018.
