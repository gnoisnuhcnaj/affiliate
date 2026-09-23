# Temuan kontrak provider (tiket 01)

Diverifikasi 2026-09-10 pada API publik Postnify. Hanya operasi baca/list yang
dijalankan; tidak ada post, komentar, atau unggahan nyata yang dikirim.

## Yang terbukti

| Kapabilitas | Status | Bukti |
|---|---|---|
| `GET /public/v1/integrations` | Didukung | Mengembalikan array; tiap item `id`, `name`, `identifier`, `profile`, `picture`, `disabled`. Tidak ada field khusus komentar. |
| Platform terhubung saat ini | — | Hanya `tiktok` (`stylecewekmahal`) dan `threads` (`arora.nathaly`). **Tidak ada integration Facebook maupun Shopee.** |
| `GET /public/v1/posts?startDate&endDate` | Didukung | `{"posts":[]}` pada rentang 90 hari; format ISO wajib milidetik. |
| Bentuk post (dari findings 2026-09-04) | Didukung | `id`, `content`, `publishDate`, `releaseURL`, `releaseId`, `state`, `intervalInDays`, `group`, `tags`, `integration{}`. |
| `type: 'schedule'` + `image[]` pada `POST /posts` | Didukung | Payload sudah dikirim klien repo (`lib/postnify.ts:185`) dan pernah berhasil (findings 2026-09-04). |
| `DELETE /posts/<id>` | Ada | ID tidak dikenal → HTTP 500 `{"statusCode":500,"message":"Internal server error"}`. |

## Yang TIDAK terbukti — jangan diklaim didukung

1. **Komentar/balasan ke post sendiri.** Klien repo hanya punya `listIntegrations`,
   `submitPost`, `fetchPostState` (`lib/postnify.ts:62`). Tidak ada metode komentar,
   tidak ada field `parentId`/`replyTo`, dan tidak ada satu pun endpoint komentar yang
   terekspos. Dokumentasi publik tidak bisa diakses (`docs.postnify.com` 403,
   `/openapi.json` dan `/swagger` 404).
2. **Permalink komentar.** Tidak ada bentuk respons yang bisa dirujuk.
3. **Waktu tayang aktual per platform.** `publishDate` ada pada objek post, tetapi
   belum pernah dibandingkan dengan waktu tayang nyata di luar Threads.
4. **Durable callback / webhook.** Tidak ada bukti adanya mekanisme callback; yang
   terbukti hanya poling `GET /posts`.

Dukungan Threads/Facebook sebagai platform **bukan** bukti bahwa API Postnify bisa
mengirim komentar. Karena itu implementasi menolak jalur komentar otomatis alih-alih
mengarang endpoint.

## Keputusan kecil yang dikunci tiket 01

| Gate | Keputusan | Alasan |
|---|---|---|
| Platform link affiliate bersama | **Shopee** | Fokus commerce saat ini; satu link aktif per produk+platform (`db/schema.ts:324`). |
| Prasyarat kunci pertama (strict snapshot) | **Blokir hanya komentar**, bukan seluruh kunci | Lebih dekat ke keputusan Q18; mencegah kunci mengunci link rusak untuk komentar tanpa menghalangi Shopee/catatan utama. |
| Caption lama berbeda | Pertahankan semua, tandai review | Tidak memilih salah satu; tidak menimpa hasil editan manusia. |
| Main lama selesai | **Bukan** bukti komentar/keranjang | Riwayat hanya membuktikan postingan utama. |
| Baris lama in-flight | Pertahankan handle, rekonsiliasi | Tidak mengirim komentar baru hanya karena main lama selesai. |
| Facebook | Tetap target; otomatis disabled | Tidak ada integration terhubung saat ini. |

## Implikasi ke tiket 05–06

- Tombol otomatis: hijau hanya bila integration terhubung **dan** platform didukung
  API. Saat ini praktisnya hanya Threads yang mungkin hijau.
- Komentar otomatis **tidak dikirim**. Tahap komentar diselesaikan manual; UI
  menampilkan alasan jujur, bukan status sukses palsu.
- Tidak ada rekayasa endpoint komentar, tidak ada `setTimeout` di UI sebagai
  pengganti orkestrasi, dan tidak ada unggahan nyata untuk membuktikan UI hijau.

---

## Koreksi 2026-09-23 — endpoint komentar ADA, tapi di surface lain

Temuan butir 1 di atas ("tidak ada satu pun endpoint komentar yang terekspos")
berlaku untuk surface yang kita pakai (`/public/v1/*` + API key), tetapi
**secara umum keliru**: spec OpenAPI Postnify di
`https://platform.postnify.com/api/docs-json` (diakses 2026-09-23, 175 path)
memuat:

| Endpoint | Method | Catatan |
|---|---|---|
| `/posts/{id}/comments` | POST | `PostsController_createComment` — **tulis komentar**. Tag `Posts`, auth session (JWT). Body tidak terdokumentasi di spec. |
| `/public/posts/{id}/comments` | GET | `PublicController_getComments` — baca komentar, terbuka tanpa auth (200 `{"comments":[]}`). |

Probe autentikasi dengan API key (id post palsu — tidak menulis apa pun):

- `GET /public/v1/posts` + key → **200** (kontrol: key valid di surface ini).
- `GET /api/posts` + key dalam 6 varian header (raw, Bearer, X-API-Key,
  ApiKey, Api-Key, query `api_key`) → **401 semua**.
- `POST /api/posts/<fake>/comments` + key → **401**, sama dengan tanpa auth.

Kesimpulan: **API key hanya di-resolve di `/public/v1/*`, dan di sana tidak ada
comment endpoint.** Menulis komentar butuh kredensial login
(`POST /auth/login` → JWT) — surface yang tidak kita autentikasi hari ini.

Dampak keputusan (permintaan user 2026-09-23): item `Auto` MUNCUL di langkah
comment (disabled + badge "Not connected"), bukan disembunyikan.
`COMMENT_AUTOMATION_SUPPORTED` tetap `false`. Aktivasi penuh = PR terpisah
berbasis `POSTNIFY_EMAIL`/`POSTNIFY_PASSWORD` → login → `POST /posts/{id}/comments`.
