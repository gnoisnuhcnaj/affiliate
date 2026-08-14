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
pnpm db:migrate        # pertama kali saja
pnpm dev               # buka http://localhost:3000
```

> **Catatan migrasi:** migration `0002` membuat ulang tabel `photos`; jika DB sudah berisi data, replay migration akan menghapus baris `collection_photos` (cascade). Backup tabel `collection_photos` dulu sebelum replay, lalu restore setelahnya.

## Menghubungkan Hermes agent

Lihat `docs/hermes-agent-brief.md` — serahkan brief itu sebagai instruksi untuk Hermes agent beserta nilai `AGENT_API_KEY` dari `.env`.

## Testing

```bash
pnpm test          # unit tests (Vitest)
pnpm agent:mock    # simulasi satu siklus agent (butuh `pnpm dev` berjalan)
```
