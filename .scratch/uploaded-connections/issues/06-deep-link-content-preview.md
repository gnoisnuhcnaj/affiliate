# 06 — Deep-link Content: klik nama di /uploaded buka modal preview

**What to build:** Nama Content di baris tabel `/uploaded` menjadi tautan ke `/content?item={id}`; halaman `/content` membaca query param tersebut dan langsung membuka modal preview item itu (gambar single_photo / strip carousel / video reel). Pengguna bisa memverifikasi media sebuah unggahan tanpa mencari manual di galeri.

**Blocked by:** None — can start immediately.

**Status:** resolved (2026-08-30) — kode & test selesai, QC browser belum

- [ ] Anchor pada nama Content di tabel /uploaded mengarah ke /content dengan param id item
- [ ] Halaman /content membuka modal preview item dari param saat load; param tidak valid diabaikan diam-diam
- [ ] Modal yang terbuka identik dengan modal saat klik baris manual (preview media benar)

## Comments

- `app/content/page.tsx` membaca `?item=` dan `components/content-view-switcher.tsx`
  membuka preview item itu di album view. Id yang tidak dikenal diabaikan tanpa error.
