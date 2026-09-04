# Temuan uji API Postnify (2026-09-04)

Rekaman investigasi yang mendasari ADR-0021 dan spec Auto Schedule. Sengaja disimpan
terpisah dari spec agar spesifikasinya tidak berubah jadi dokumentasi vendor — tapi detail
teknis ini terlalu mudah hilang dan terlalu mahal untuk ditemukan ulang.

## Kredensial & endpoint

Terautentikasi OAuth2, kredensial di `~/.postnify/credentials.json`:

```
GET  https://platform.postnify.com/api/public/v1/integrations
POST https://platform.postnify.com/api/public/v1/posts
GET  https://platform.postnify.com/api/public/v1/posts?startDate=…&endDate=…
DELETE https://platform.postnify.com/api/public/v1/posts/<id>
Authorization: <api key>       ← nilai MENTAH, bukan "Bearer …"
```

Catatan: Python `urllib` mendapat **403** pada endpoint ini; `curl` berhasil. Kemungkinan
pemeriksaan User-Agent atau header di sisi server. Gunakan `curl` (atau fetch Node) saat
menguji manual.

## Dua jebakan bentuk respons

1. `POST /posts` mengembalikan **array** dengan hanya id:
   ```json
   [{ "postId": "cmtmpdldb003jo97c2gthcyvh", "integration": "cmtmp8u1y003io97c55me6l02" }]
   ```
   Tidak ada URL di sini.

2. `GET /posts` mengembalikan **objek berisi array**, bukan array langsung:
   ```json
   { "posts": [ … ] }
   ```
   Dan `startDate`/`endDate` **wajib** format ISO 8601 lengkap — nilai tanpa milidetik
   (`…T00:00:00Z`) ditolak dengan 400; `…T00:00:00.000Z` diterima.

## Siklus nyata satu post

Dijadwalkan ke integration Threads `@arora.nathaly`, dipantau sampai tayang:

| Saat | `state` | `releaseId` | `releaseURL` |
|---|---|---|---|
| baru dibuat | `QUEUE` | `null` | `null` |
| setelah tayang | `PUBLISHED` | `18103587319965204` | `https://www.threads.com/@arora.nathaly/post/Dc2_KXoDje_` |

Field pada objek post: `id`, `content`, `publishDate`, `releaseURL`, `releaseId`, `state`,
`intervalInDays`, `group`, `tags`, `integration{id, providerIdentifier, name, picture}`.

**URL lolos validasi yang sudah ada di repo.** `detectPlatform('https://www.threads.com/…')`
→ `threads`, dan `normalizePostUrl` menerimanya apa adanya. `lib/api-unggahan.ts` tidak perlu
diubah. (Diverifikasi dengan menjalankan langsung kedua fungsi itu — bukan dengan membaca
kodenya.)

## Pemetaan akun

Integration mengembalikan `profile`, bukan username tampilan:

```json
{ "id": "cmtmp8u1y003io97c55me6l02", "name": "arora.nathaly",
  "identifier": "threads", "disabled": false, "profile": "arora.nathaly" }
```

Pencocokan `accounts.username` → `integration.profile` berhasil untuk `@arora.nathaly`,
tetapi data uji memperlihatkan kelemahannya: akun TikTok dan Shopee di registry **berusername
sama persis** (`LivouGroup Default`), sehingga username tidak bisa membedakan keduanya. Itu
sebabnya ADR-0021 memilih kolom pemetaan eksplisit.

`disabled: false` **bukan** penanda koneksi sehat — hanya berarti integration tidak
dimatikan. Token bisa kedaluwarsa tanpa mengubahnya.

## Yang belum terjawab

- Apakah **semua** platform mengisi `releaseURL` bersamaan dengan `PUBLISHED`? Terbukti untuk
  Threads; dokumentasi tidak menjanjikannya untuk platform lain. Dokumentasi menyebut
  `posts:missing` + `posts:connect` untuk platform yang tidak mengembalikan id seketika
  (TikTok disebut eksplisit) — jadi ada jalur pemulihan, tetapi belum diuji.
- Apakah `state` punya nilai selain `QUEUE` dan `PUBLISHED` (mis. untuk gagal)? Belum
  teramati. Desain memilih `failed` di sisi kita daripada mengandalkan status mesin yang
  belum terbukti ada.

## Pembersihan pasca-uji

- Akun uji `arora.nathaly` **diarsipkan** (bukan dihapus) lewat `POST /api/accounts/[id]/archive`.
- Post percobaan dihapus dari Postnify lewat `DELETE /posts/<id>` (mengembalikan
  `{"error":true}` dengan HTTP 200 — jangan baca status 200 sebagai keberhasilan).
- `CREDENTIALS_SECRET` ditambahkan ke `.env` lokal; sebelumnya pembuatan akun gagal 503.
  File itu git-ignored, jadi tidak ikut tercommit.

## Cara mengulang uji ini

```bash
KEY=$(python3 -c "import json;print(json.load(open('$HOME/.postnify/credentials.json'))['accessToken'])")
curl -s https://platform.postnify.com/api/public/v1/integrations -H "Authorization: $KEY"
```
