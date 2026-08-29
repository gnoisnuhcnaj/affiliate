# 06 — Rename route: /gallery→/content, /products→/brand-product

Status: resolved (2026-08-30)
Blocked by: —

## Tujuan

URL konsisten dengan label nav yang sudah ada ("Content", "Brand Product"). Murni UI routing; `/api/*` dan `/photos/[filename]` TIDAK disentuh; docs openapi aman (hanya API agent).

## Pekerjaan

1. Pindah `app/gallery/page.tsx` → `app/content/page.tsx`; `app/products/page.tsx` → `app/brand-product/page.tsx`.
2. Update semua href/push internal (~8 file): `components/app-sidebar.tsx`, `product-carousel-modal.tsx`, `product-view-switcher.tsx`, `gallery-upload-sheet.tsx`, `new-product-dialog.tsx`, `collections/[id]/page.tsx`, `content-album-view.tsx`, `content-table-view.tsx`, `content-view-switcher.tsx`, `product-detail-drawer.tsx`.
3. Grep sisa `'gallery'`/`'/products'` sebagai ROUTE saja — string domain lain (mis. `/api/products`, `/photos/`) jangan ikut berubah.
4. Cek test/lint tidak ada yang hardcode route lama.

## Acceptance

- Navigasi sidebar ke dua halaman baru bekerja; tidak ada 404 dari tautan internal (`grep` bersih).
- QC ego-browser singkat: buka /content dan /brand-product via task space `Affiliate-QC`, tutup tab setelahnya.

## Comments

- Selesai. `/content` dan `/brand-product` sudah jadi route aktif dan terdaftar di
  `lib/pages.ts` (ADR-0011). Grep route lama `/gallery` & `/products` bersih untuk pemakaian UI.
