# Thread Posting Dashboard

Dashboard local untuk mengoperasikan kampanye affiliate Threads bersama Hermes agent (Nous Research).

## Fitur

- **Gallery** — upload foto produk bebas, masing-masing dengan link affiliate (Shopee).
- **Koleksi** — album yang mengambil foto dari gallery + caption template.
- **Posting Tracker** — semua komentar yang sudah disebarkan agent, dengan link ke postingan & komentar.
- **Viral Hunting** — hasil hunting agent dengan insights (likes/komentar/repost/quotes).
- **Akun Hermes** — kelola akun Threads agent + batas harian per akun.
- **Agent API** — REST API dengan API key untuk Hermes agent (polling task, lapor hasil).

## Menjalankan

```bash
pnpm install
cp .env.example .env   # lalu isi AGENT_API_KEY dengan string acak
pnpm dev               # buka http://localhost:3000
```

## Database

- **Lokal (default):** Postgres embedded (PGlite) di `data/pg` — tanpa setup apa pun.
- **Produksi/VPS:** set `DATABASE_URL` ke Postgres (misal service Postgres openship). Migration otomatis saat app start. Panduan lengkap: `docs/deploy-openship.md`.

## Menghubungkan Hermes agent

Lihat `docs/hermes-agent-brief.md` — serahkan brief itu sebagai instruksi untuk Hermes agent beserta nilai `AGENT_API_KEY` dari `.env`.

## Testing

```bash
pnpm test          # unit tests (Vitest)
pnpm agent:mock    # simulasi satu siklus agent (butuh `pnpm dev` berjalan)
```
