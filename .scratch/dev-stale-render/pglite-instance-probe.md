# Probe: dua instance PGlite tidak saling melihat tulisan

Tanggal: 2026-08-30 — eksperimen mandiri (tanpa Next), menjawab .scratch/dev-stale-render.

## Pertanyaan

Apakah dua instance PGlite yang membuka `dataDir` sama saling melihat tulisan?
Ini penentu: kalau tidak, maka "satu proses" bukan jaminan "satu database".

## Hasil

```
A reads:            [ { v: 'first' } ]
B reads:            [ { v: 'first' } ]
A after write:      [ { v: 'first' }, { v: 'second' } ]
B after A write:    [ { v: 'first' } ]   ← B tidak melihat tulisan A
```

**Kesimpulan: TIDAK saling melihat.** Tiap instance memegang buffer/cache-nya sendiri
sejak dibuka; tidak ada notifikasi lintas-instance.

## Implikasi untuk repo ini

- `db/index.ts` meng-cache **promise**-nya di `globalThis`, bukan instance-nya. Guard itu
  hanya efektif kalau modul `@/db` dievaluasi tepat sekali per proses.
- Kalau Next 16 dev mengevaluasi `@/db` di dua realm (RSC vs route handler), tiap realm
  membuka instance sendiri → gejala render beku persis seperti yang dilaporkan.
- Pemeriksaan `lsof` untuk "fd `data/pg` dobel" **bukan bukti aman** — PGlite memetakan
  datanya sendiri dan tidak selalu tampil sebagai fd ganda yang jelas.

## Fakta pendukung: `globalThis` memang shared lintas modul di Node

Probe terpisah membuktikan marker di `globalThis` terlihat oleh modul lain dalam proses
yang sama. Jadi kalau guard gagal, penyebabnya adalah **modul dievaluasi ulang** (state
per-realm), bukan `globalThis` yang tidak shared.

## Repro cepat

```js
import { PGlite } from '@electric-sql/pglite'
const a = new PGlite(dir); const b = new PGlite(dir)
await a.exec(`CREATE TABLE t (v text); INSERT INTO t VALUES ('first');`)
await a.exec(`INSERT INTO t VALUES ('second');`)
;(await a.query('SELECT v FROM t')).rows  // 2 baris
;(await b.query('SELECT v FROM t')).rows  // 1 baris — stale
```

## Arah perbaikan

Jauhkan koneksi dari ketergantungan pada "modul dievaluasi sekali": PGlite lewat TCP
(`@electric-sql/pglite-socket`) atau Postgres embedded TCP sungguhan. Keduanya membuat
pola multi-realm/multi-proses jadi non-issue sekaligus menurunkan risiko korupsi.
