# 03 — Kontrak: migrasi masuk ketiga registry + bongkar endpoint lama

**What to build:** Setelah deploy, seluruh baris Akun Sosmed & Akun Affiliate menjadi baris
Registry Akun (id asli dipertahankan sehingga relasi unggahan/link komisi/task/posting tetap
menempel), dua tabel lama tiada, dan semua konsumen kini membaca registry: picker publikasi
Unggahan serta pemilik Link Affiliate komisi menampilkan akun yang belum diarsipkan (pemilik
komisi disaring platform shopee/tiktok). Endpoint & lib & komponen social-accounts/
affiliate-accounts dihapus bersih beserta testnya. Langkah contract dari ADR-0009.

**Blocked by:** 01, 02

**Status:** done

- [x] Satu migration hand-edited (0018_sad_tinkerer): UNIQUE(username) global sudah dilepas di
      0017; UPDATE disambiguasi nama bentrok (suffix ` ·sosmed` / ` ·afiliasi`); INSERT..SELECT
      backfill kedua tabel lama (name→username, id asli, platform sumber, handledBy ikut utk
      sosmed, notes→persona); repoint FK unggahans.social_account_id &
      product_affiliate_links.affiliate_account_id ke accounts; DROP TABLE social_accounts,
      affiliate_accounts
- [x] Rantai migration PGlite lolos di suite + test khusus backfill (tests/schema.test.ts):
      chain 0000→0017 via journal, seed legacy rows, eksekusi 0018 manual → id tetap, kolom
      terbawa, collision suffix, tabel lama tiada, FK baru menerima id hasil migrasi & menolak
      id asing
- [x] Konsumen Unggahan membaca /api/accounts: lib/api-unggahan.ts (list view),
      lib/api-unggahan-metrics.ts (join queue), app/api/unggahan[/id]/route.ts (validasi),
      unggahan-panel.tsx (picker, filter !archivedAt)
- [x] Konsumen Link Affiliate produk membaca /api/accounts disaring platform shopee/tiktok +
      !archivedAt (new-product-dialog.tsx, affiliate-link-section.tsx); validasi server
      products/route.ts & affiliate-links/route.ts kini cek kecocokan platform pemilik;
      atribusi komisi existing tetap tampil (join username)
- [x] Endpoint `/api/social-accounts/*`, `/api/affiliate-accounts/*`, `/api/threads-accounts/*`
      (sisa transisi), lib api-social-accounts/api-affiliate-accounts, komponen lama
      (social-*, affiliate-account-*, new-account-dialog, account-actions) + test terkait
      dihapus; grep bersih. PLATFORM_LABELS pindah ke new-unggahan-dialog.tsx
- [x] docs/openapi.json diverifikasi (hanya path agent, tak menyentuh accounts; field
      accountName queue metrics tak berubah) & hermes-agent-brief bersih; CONTEXT.md/ADR-0009
      sinkron (+ catatan konsekuensi migrasi)
- [x] Catatan deploy di docs/deploy-openship.md: env `CREDENTIALS_SECRET` wajib terpasang
      SEBELUM deploy/migration + penjelasan migration 0018; tsc/lint/full suite hijau
