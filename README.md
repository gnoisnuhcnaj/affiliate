# Affiliate LivouGroup

Dashboard untuk mengoperasikan kampanye affiliate bersama Hermes agent (Nous Research): kelola library Content (foto, carousel, reel) + link affiliate, catat Unggahan ke tiap platform, agent menyebarkan komentar berisi foto + link ke postingan Threads yang ramai, dashboard memantau hasil sebaran + hunting postingan viral.

## Fitur

- **Content** — library aset (single photo, carousel, reel); tiap Content bisa di-link ke beberapa produk terdaftar.
- **Brand Product** — registry produk brand dengan link produk langsung Shopee (wajib) & TikTok (opsional); link affiliate diikat ke Akun Affiliate pemilik komisi.
- **Uploaded** — catat publikasi satu Content ke satu platform oleh satu akun, lengkap metrik & riwayat snapshot.
- **Auto Comment** (`/auto-comment`) — semua komentar yang sudah disebarkan agent, tampilan kanban per akun + snapshot postingan target. Dulu bernama "Posting Tracker" di `/tracker`.
- **Viral Hunting** — hasil hunting agent dengan insights (likes/komentar/repost/quotes).
- **Akun** — registry akun lintas platform (kredensial terenkripsi, persona, PIC) + batas harian agent.
- **Tim** — anggota tim & hak akses halaman per orang.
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

Foto disimpan di **object storage S3-compatible** (bucket `affiliate-product`; Cloudflare R2) — tanpa volume/folder foto di server. Byte disajikan lewat **proxy app** di `/photos/[filename]`, bukan URL publik storage. Upload butuh env storage lengkap: `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL` (lihat `.env.example`). Tanpa env tersebut, upload ditolak (503).

⚠️ **Jangan pakai domain publik bawaan R2 (`pub-*.r2.dev`) untuk `S3_PUBLIC_URL`.** Sertifikat TLS domain itu dikelola Cloudflare dan bisa kedaluwarsa tanpa bisa diperpanjang sendiri (terjadi 2026-08: akses gagal dengan `SSL certificate problem: certificate has expired`). Aplikasi sendiri tetap aman karena foto diproxy lewat `/photos`, tetapi payload untuk Hermes agent membawa URL `S3_PUBLIC_URL` — agent akan gagal mengunduh foto bila sertifikatnya bermasalah. Solusinya: aktifkan **Custom Domain** pada bucket R2 (domain sendiri yang dikelola Cloudflare), lalu isi `S3_PUBLIC_URL` dengan domain itu. Lihat `docs/deploy-openship.md`.

## Menghubungkan Hermes agent

Lihat `docs/hermes-agent-brief.md` — serahkan brief itu sebagai instruksi untuk Hermes agent beserta base URL app dan nilai `AGENT_API_KEY` dari `.env`.

## Testing

```bash
pnpm test          # unit tests (Vitest)
pnpm lint          # eslint
pnpm agent:mock    # simulasi satu siklus agent (butuh `pnpm dev` berjalan)
pnpm seed:demo     # isi data dummy (butuh `pnpm dev` + env storage)
pnpm staff:create  # buat anggota tim + login (matikan dev server bila target lokal)
```

⚠️ PGlite (data/pg) hanya boleh dibuka SATU proses. Dua proses yang membuka bersamaan akan membuat database corrupt — guard otomatis menolak proses kedua dengan menyebut PID pemegangnya. Matikan dev server dengan Ctrl+C, bukan kill. Lihat bagian "PGlite Rentan Corrupt" di CLAUDE.md untuk pemulihan.

## Produksi

Live di `https://affiliate.livougroup.com` — panduan deploy & env ada di `docs/deploy-openship.md`.
