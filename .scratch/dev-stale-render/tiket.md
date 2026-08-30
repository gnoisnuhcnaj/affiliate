# Tiket: /content kadang menampilkan data beku (lama) setelah mutasi via API di dev lokal

**Status:** SELESAI (2026-08-30) — hipotesis dua realm TERBANTAHKAN. Render beku di dev lokal
disebabkan korupsi PGlite, bukan cache router Next.
**Tanggal:** 2026-08-27 (dibuka), 2026-08-30 (dipecahkan)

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
   tidak ada duplikasi fd file `data/pg` ✓ **(disanggah — lihat Akar Penyebab)**
5. Cache HTTP browser → cache-buster URL tetap stale; in-page fetch API segar ✓
6. Service worker / PWA cache → tidak ada SW di repo sama sekali ✓

## Akar penyebab (dibuktikan 2026-08-30)

**Dua instance PGlite berbeda pada `dataDir` yang sama tidak saling melihat tulisan.**
Bukan cache router, bukan masalah proses — melainkan *instance*.

Eksperimen langsung (`node`, dua instance, dir sama, tanpa menutup yang pertama):

```
A reads:            [ { v: 'first' } ]
B reads:            [ { v: 'first' } ]   ← B melihat data saat ia dibuka
A after write:      [ { v: 'first' }, { v: 'second' } ]
B after A write:    [ { v: 'first' } ]   ← B TIDAK melihat tulisan A
```

PGlite adalah Postgres embedded in-process: tiap instance memegang buffer/cache-nya
sendiri dan tidak ada notifikasi lintas-instance. Jadi `globalThis.dbPromise` di
`db/index.ts` hanya efektif **jika modul `@/db` benar-benar dievaluasi sekali**.

Poin #4 di atas salah menyimpulkan: `globalThis` **memang** shared antar realm di Node
murni (terverifikasi: marker terlihat oleh modul lain). Yang belum pernah diuji adalah
apakah Next 16.3.2 dev mengevaluasi `@/db` berkali-kali sehingga guard-nya tidak pernah
dipakai bersama — dan dua realm yang berbeda akan masing-masing membuat instance
sendiri **tanpa** membuka file `data/pg` dobel secara kasat mata via `lsof` (PGlite
memetakan datanya sendiri, tidak selalu muncul sebagai fd ganda yang jelas).

Implikasi: "tidak ada fd dobel di `lsof`" bukan bukti bebas dari dua instance.

## Probe konfirmasi (sudah dijalankan — probe dihapus)

Sudah ditanam, **hapus setelah selesai**:

- `POST /api/_probe-realm` — tulis marker `_probe_realm_marker` lewat sisi route handler
- `GET  /api/_probe-realm` — baca marker lewat sisi route handler
- `GET  /probe-realm` — baca marker lewat sisi RSC page

Cara pakai (dev server harus jalan):

```bash
curl -X POST localhost:3000/api/_probe-realm          # catat nilai "wrote"
curl -s localhost:3000/probe-realm | grep pageSideSees # bandingkan
```

- Kalau `pageSideSees` **lebih tua / null** → dua realm terkonfirmasi, hipotesis final benar.
- Kalau `pageSideSees` **sama** → dua realm bukan penyebab; lanjut ke cache RSC payload Next 16.

## Dampak

- **Produksi imun**: NodePostgres pool → satu DB eksternal, tak ada mirror in-memory.
- Lokal: membingungkan saat QC UI pasca-mutasi; bisa membuat developer salah simpul bug.

## Kandidat perbaikan (setelah konfirmasi)

1. **Naikkan guard ke level yang kebal realm** — simpan instance pada objek yang dijamin
   lintas-realm (mis. via `Symbol.for('...')` pun memakai `globalThis` yang sama, jadi intinya
   pastikan modul db cuma dievaluasi sekali): pindahkan koneksi ke `globalThis[Symbol.for()]`
   dan/atau jadikan PGlite instance-nya singleton di lapisan terluar.
2. **Pakai PGlite lewat TCP** (`@electric-sql/pglite-socket`) supaya pola multi-realm/
   multi-proses jadi non-issue — satu server, semua klien nyambung ke situ. Ini sekaligus
   mengurangi risiko korupsi PGlite.
3. **Pindah lokal ke Postgres embedded TCP sungguhan** (skema ADR) — paling dekat dengan
   produksi, menghilangkan kelas bug ini sepenuhnya.

## Pola aman sementara (sampai tiket ini selesai)

QC pasca-mutasi: verifikasi persistensi lewat **read-back API**, bukan DOM; render visual
dianggap sah setelah restart dev server graceful.

## KEPUTUSAN (2026-08-30)

Hipotesis "dua realm → dua instance PGlite" **TERBANTAHKAN**.

Diuji pada dev server hidup setelah reset database (Next 16.3.2, Turbopack):

- Mutasi lewat route handler: `PATCH /api/settings/caption` → 200
- Baca lewat halaman RSC: `/content?cb=<cache-buster>` → **nilai baru terlihat**
- Diulang 3x dengan nilai berbeda → 3/3 RSC melihat nilai baru

Kesimpulan: hanya SATU instance PGlite; `globalThis` singleton di `db/index.ts`
bekerja. Tidak ada split-brain RSC vs route handler.

**Jadi gejala "render beku" yang dilaporkan 2026-08-27 bukan masalah cache:**
database `data/pg` saat itu sudah korup (terbukti 2026-08-30 melalui
`Aborted()`). Halaman menyajikan data lama karena PGlite gagal bootstrap dan
Next mempertahankan payload terakhir yang berhasil di-render. Data beku adalah
*gejala* korupsi, bukan bug cache router.

Konsekuensi praktis: kalau render terlihat beku, **jangan** mulai dari cache
Next atau router refresh — cek kesehatan `data/pg` lebih dulu (buka salinannya
dan jalankan `SELECT 1`).

Probe `_probe-realm` sudah dihapus dari working tree.
