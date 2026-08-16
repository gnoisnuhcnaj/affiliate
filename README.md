# Affiliate LivouGroup

Dashboard untuk mengoperasikan kampanye affiliate Threads bersama Hermes agent (Nous Research): kelola gallery foto produk + link affiliate, susun jadi koleksi, agent menyebarkan komentar berisi foto + link ke postingan ramai, dashboard memantau hasil sebaran + hunting postingan viral.

## Fitur

- **Produk** — registry produk brand dengan link affiliate Shopee (wajib) & TikTok (opsional); sumber kebenaran link untuk gallery.
- **Gallery** — foto produk; tiap foto bisa di-link ke produk terdaftar (link di-snapshot saat link).
- **Koleksi** — album yang mengambil foto dari gallery + caption template.
- **Posting Tracker** — semua komentar yang sudah disebarkan agent, tampilan kanban per akun + snapshot postingan target.
- **Viral Hunting** — hasil hunting agent dengan insights (likes/komentar/repost/quotes).
- **Akun Hermes** — kelola akun Threads agent + batas harian per akun.
- **Agent API** — REST API dengan API key untuk Hermes agent (polling task, lapor hasil).

## Menjalankan

```bash
pnpm install
cp .env.example .env   # isi AGENT_API_KEY + kredensial storage (S3_*)
pnpm dev               # buka http://localhost:3000
```

## Database

- **Lokal (default):** Postgres embedded (PGlite) di `data/pg` — tanpa setup apa pun.
- **Produksi/VPS:** set `DATABASE_URL` ke Postgres (misal service Postgres openship). Migration otomatis saat app start. Panduan lengkap: `docs/deploy-openship.md`.

## Storage foto

Foto disimpan di **object storage S3-compatible** (bucket `affiliate-product`; saat ini Cloudflare R2) dan disajikan via URL publik — tanpa volume/folder foto di server. Upload foto butuh env storage lengkap: `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL` (lihat `.env.example`). Tanpa env tersebut, upload ditolak (503).

⚠️ Domain publik generik `pub-*.r2.dev` tidak terjangkau dari jaringan Indonesia — rencana produksi pindah ke MinIO/openship Object Storage dengan domain VPS sendiri (kode sudah S3-generik; tinggal ganti env). Lihat `docs/deploy-openship.md`.

## Menghubungkan Hermes agent

Lihat `docs/hermes-agent-brief.md` — serahkan brief itu sebagai instruksi untuk Hermes agent beserta base URL app dan nilai `AGENT_API_KEY` dari `.env`.

## Testing

```bash
pnpm test          # unit tests (Vitest)
pnpm agent:mock    # simulasi satu siklus agent (butuh `pnpm dev` berjalan)
```

## Produksi

Live di `https://affiliate.livougroup.com` — panduan deploy & env ada di `docs/deploy-openship.md`.
