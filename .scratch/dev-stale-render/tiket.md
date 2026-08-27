# Tiket: /content kadang menampilkan data beku (lama) setelah mutasi via API di dev lokal

**Status:** open — fenomena terverifikasi, akar mekanis belum ditetapkan
**Tanggal:** 2026-08-27

## Gejala (direproduksi berulang)

Setelah PATCH `/api/photos/[id]` sukses 200, halaman `/content` yang di-render ulang
(reload penuh + cache-buster URL) tetap menyajikan snapshot teks LAMA pada kartu grid,
sementara bukti lain semua segar:

- `GET /api/photos` dari tab browser itu sendiri → nilai BARU (`cache: no-store`)
- `curl` langsung ke `/content` dengan cookie sama → HTML memuat nilai BARU
- DB tersimpan benar (round-trip API read-back konsisten)
- `lsof`: HANYA satu proses next-server; TIDAK ada file `data/pg/*` yang dibuka dobel
- Halaman sudah `export const dynamic = 'force-dynamic'`

## Yang sudah disingkirkan sebagai penyebab

1. Migration/route module stale → empty-field probe balik 400 dengan pesan kode baru ✓
2. Full-route cache Next → page force-dynamic ✓
3. Dua proses dev / dua PGlite instance → ps + lsof single ✓
4. Duplikat modul dalam satu proses (klasik realm Turbopack) → globalThis guard +
   tidak ada duplikasi fd file `data/pg` ✓
5. Cache HTTP browser → cache-buster URL tetap stale; in-page fetch API segar ✓

## Sisa hipotesis utama

Layer presentasi antara respons server dan commit React/flight payload di mode dev
(mis. client router cache Next 16.3.2 yang mengabaikan invalidation untuk navigasi
dokumen baru bila URL "secara segment" identik). Belum difalsifikasi langsung.

## Dampak

- **Produksi imun**: NodePostgres pool → satu DB eksternal, tak ada mirror in-memory.
- Lokal: membingungkan saat QC UI pasca-mutasi; bisa membuat developer salah simpul bug.

## Pola aman sementara (sampai tiket ini selesai)

QC pasca-mutasi: verifikasi persistensi lewat **read-back `/api/photos`**, bukan DOM;
render visual dianggap sah setelah restart dev server graceful.

## Kandidat perbaikan struktural

- Investigasi cache router/payload Next 16 dev mode (mungkin naikkan/migrasi minor).
- Jangka panjang: PGlite lokal → embedded postgres TCP (skema ADR) supaya pola
  multi-realm/per-proses jadi non-issue sekaligus (nyambung ke risiko korupsi PGlite).
