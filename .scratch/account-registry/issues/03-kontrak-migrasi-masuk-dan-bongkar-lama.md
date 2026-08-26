# 03 — Kontrak: migrasi masuk ketiga registry + bongkar endpoint lama

**What to build:** Setelah deploy, seluruh baris Akun Sosmed & Akun Affiliate menjadi baris
Registry Akun (id asli dipertahankan sehingga relasi unggahan/link komisi/task/posting tetap
menempel), dua tabel lama tiada, dan semua konsumen kini membaca registry: picker publikasi
Unggahan serta pemilik Link Affiliate komisi menampilkan akun yang belum diarsipkan (pemilik
komisi disaring platform shopee/tiktok). Endpoint & lib & komponen social-accounts/
affiliate-accounts dihapus bersih beserta testnya. Langkah contract dari ADR-0009.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] Satu migration hand-edited: ALTER accounts lepaskan UNIQUE(username) → partial unique
      index (platform, username) WHERE archived_at IS NULL; INSERT..SELECT backfill kedua tabel
      lama (name→username, id asli, platform sumber, handledBy ikut utk sosmed); repoint FK
      unggahans.social_account_id & product_affiliate_links.affiliate_account_id ke accounts;
      DROP TABLE social_accounts, affiliate_accounts
- [ ] Rantai migration PGlite lolos di suite (backfill terverifikasi test: jumlah baris,
      platform, id tetap; FK lama tiada)
- [ ] Konsumen Unggahan (panel/picker/insert) membaca /api/accounts (archivedAt IS NULL)
- [ ] Konsumen Link Affiliate produk membaca /api/accounts disaring platform shopee/tiktok;
      atribusi komisi existing tetap tampil benar
- [ ] Endpoint `/api/social-accounts/*`, `/api/affiliate-accounts/*`, lib & komponennya, dan
      test terkait dihapus; grep tidak menyisakan referensi
- [ ] `docs/openapi.json` & hermes-agent-brief diverifikasi tetap akurat (tidak ada path agent
      yang menyentuh accounts); CONTEXT.md/ADR sudah sinkron (ADR-0009)
- [ ] Catatan deploy: env produksi butuh `CREDENTIALS_SECRET` SEBELUM migration dijalankan
      agar reveal tetap berfungsi; tsc/lint/full suite hijau
