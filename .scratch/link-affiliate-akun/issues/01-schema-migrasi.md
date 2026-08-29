# 01 — Schema + migrasi: affiliate_accounts, product_affiliate_links, repurpose kolom produk

Status: resolved (2026-08-30)
Blocked by: —

## Tujuan

Fondasi data untuk model baru (ADR-0003), vertikal sampai DB ter-migrate dan helper resolusi link teruji.

## Pekerjaan

1. `db/schema.ts`:
   - Tabel `affiliate_accounts`: `id` (text PK nanoid), `name` text notNull, `platform` text notNull (`'shopee' | 'tiktok'`), `status` text notNull default `'active'`, `notes` text nullable, `createdAt` text notNull defaultFn nowIso. Konsisten dengan gaya tabel lain.
   - Tabel `product_affiliate_links`: `id` PK, `productId` → products.id onDelete cascade, `affiliateAccountId` → affiliate_accounts.id onDelete cascade, `platform` text notNull, `link` text notNull, `createdAt`. **Unique index `(productId, platform)`** — max 1 aktif per platform per produk.
2. Repurpose komentar kolom `products.shopeeLink`/`tiktokLink` → Link Produk Langsung (tanpa perubahan tipe; shopeeLink tetap notNull).
3. Migrasi Drizzle: `pnpm db:generate`, review SQL manual (auto-migrate jalan saat start).
4. **Migrasi data** di migration atau script idempoten yang ikut auto-run:
   - Buat Akun Affiliate placeholder "LivouGroup Default" platform `shopee` (+ baris `tiktok`) bila belum ada.
   - Untuk tiap produk yang punya nilai lama: pindahkan ke `product_affiliate_links` bila barisnya belum ada (idempoten).
5. `lib/products.ts` (baru) — fungsi murni teruji:
   - `resolveProductLinks(product, links)`: `{shopee: {link, owner} | null-ish}` per platform dengan prioritas Link Affiliate → Link Produk Langsung.
   - Ganti `lib/photos.ts#effectiveAffiliateLink` agar konsumen live-resolve (lihat tiket 03); helper ini tetap ada sebagai fallback legacy foto standalone.

## Tests (TDD seams)

- `tests/product-links.test.ts`: prioritas resolusi (affiliate > langsung > kosong), unik per platform, fallback legacy.
- Schema test: unique constraint (productId, platform).

## Acceptance

- `pnpm db:generate` menghasilkan migrasi bersih; app start tanpa error lokal (PGlite) dan data existing pindah ke struktur baru.
- `pnpm test` hijau.

## Comments

- Selesai. `product_affiliate_links` hidup dengan unique index `(productId, platform)`;
  helper `lib/products.ts#effectiveProductLinks` mengerjakan prioritas
  Link Affiliate → Link Produk Langsung (test: `tests/product-links.test.ts`).
- **Penyimpangan dari rencana awal:** tidak pernah ada tabel `affiliate_accounts`.
  ADR-0009 (registry akun tunggal) menggabungkan semua akun ke tabel `accounts`, jadi
  `product_affiliate_links.affiliateAccountId` menunjuk `accounts.id`. Pemilik link difilter
  platform shopee/tiktok + `archivedAt IS NULL`. Migrasi 0018 mem-backfill baris lama
  (`affiliate_accounts` → `accounts`, id asli dipertahankan) lalu menjatuhkan tabel lamanya.
- Kolom `products.shopeeLink`/`tiktokLink` sudah jadi Link Produk Langsung; register produk
  mewajibkan link Shopee langsung, link afiliasi diisi belakangan lewat drawer detail produk.
