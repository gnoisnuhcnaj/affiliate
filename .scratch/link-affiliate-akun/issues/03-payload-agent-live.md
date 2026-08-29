# 03 — Resolusi live di payload agent + docs API

Status: resolved (2026-08-30)
Blocked by: 01

## Tujuan

Link yang dipakai komentar agent selalu kondisi terbaru produk (live), plus link TikTok efektif per foto. Ini menggantikan perilaku snapshot ADR-0001.

## Pekerjaan

1. `lib/api-tasks.ts`:
   - Saat menyusun `photos[]`, resolve live: join `photos.productId → products` + ambil `product_affiliate_links` produk itu; fallback Link Produk Langsung; foto standalone → legacy `affiliateLink`.
   - `photos[].affiliateLink` = efektif Shopee-priority (bentuk lama, tidak breaking).
   - Field BARU per foto: `tiktokAffiliateLink: string | null` (efektif TikTok).
   - `{link}` caption & top-level `affiliateLink` tetap dari foto pertama (Shopee-priority) — tidak berubah.
2. **Docs WAJIB sinkron** (aturan CLAUDE.md):
   - `docs/openapi.json`: tambah `tiktokAffiliateLink` pada schema item `photos[]` payload task (nullable).
   - `docs/hermes-agent-brief.md`: update tabel tools/baris field payload.
3. Update test `tests/api-tasks.test.ts`: kasus live-resolve (ganti link afiliasi → fetch berikutnya bawa link baru), fallback ke link langsung saat afiliasi kosong, foto standalone legacy, field tiktok.

## Acceptance

- Payload sesuai spec openapi.json (sinkron).
- `pnpm test` hijau.

## Comments

- Selesai. `lib/api-tasks.ts#currentProductLinks` me-resolve live; payload mengirim
  `tiktokAffiliateLink` per foto dan `docs/openapi.json` + `docs/hermes-agent-brief.md`
  sudah memuat field itu.
