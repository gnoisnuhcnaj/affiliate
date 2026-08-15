# Product Metadata + Gallery Filter — Design Doc

**Tanggal:** 2026-08-15
**Status:** Approved untuk implementation plan
**Lokasi:** `/Users/janchunsiong/thread-posting`

## 1. Tujuan

Saat register produk baru di gallery, selain foto + Shopee affiliate link, user juga memasukkan: **nama produk**, **brand**, **nama PIC**; date create otomatis (`uploadedAt` yang sudah ada). Gallery memiliki **filter**: search nama produk, brand, PIC.

## 2. Keputusan

| Aspek | Keputusan |
|---|---|
| Model | **1 foto = 1 produk** (metadata menempel di tabel `photos`) |
| Date create | otomatis via `uploadedAt` (sudah ada) |
| Filter gallery | search nama produk + dropdown brand + dropdown PIC, filter client-side, bisa kombinasi, ada tombol reset |
| Data existing | 2 foto existing tetap ada, field baru kosong (`''`), dilengkapi via dialog edit |

## 3. Data model

Tambah 3 kolom ke `photos` (ALTER TABLE ADD COLUMN, default `''` — aman untuk data existing, tanpa recreate tabel):

| Kolom | Tipe | Keterangan |
|---|---|---|
| `productName` | text NOT NULL default `''` | nama produk |
| `brand` | text NOT NULL default `''` | brand |
| `picName` | text NOT NULL default `''` | nama PIC |

`uploadedAt` (sudah ada) berfungsi sebagai date create.

## 4. Upload & API

- Form upload per foto: link affiliate, nama produk, brand, PIC — semua wajib terisi sebelum Simpan aktif.
- `POST /api/photos` menerima `productNames[]`, `brands[]`, `pics[]` sejajar dengan file; 400 jika ada yang kosong/tidak sejajar.
- `PATCH /api/photos/:id` bisa edit semua field (affiliateLink, productName, brand, picName) — untuk melengkapi data lama.
- Response photo object diperluas dengan field baru.

## 5. Gallery UI

- Kartu foto menampilkan: gambar 4:5, nama produk (judul), `brand · PIC`.
- Filter bar di atas grid (client-side):
  - Search nama produk (input teks)
  - Dropdown brand (opsi otomatis dari data)
  - Dropdown PIC (opsi otomatis dari data)
  - Kombinasi bersamaan; tombol reset
- Dialog detail foto: edit semua metadata.

## 6. Agent payload + Hermes brief

`photos[]` di payload diperluas: `{ url, affiliateLink, productName, brand }`.
`docs/hermes-agent-brief.md`: instruksikan caption menyebut nama produk/brand secara natural.

## 7. Testing & migrasi

- Migration ALTER TABLE (aman, tanpa recreate).
- Test: upload dengan metadata, PATCH edit, response berisi field baru.
- Data existing aman (field `''`).
- `pnpm test` + tsc + lint hijau.

## 8. Risiko

- Field metadata kosong untuk 2 foto existing — bisa dilengkapi manual via dialog edit.
- Tidak ada constraint unik brand/PIC (free text) — dropdown dibangun dinamis dari data.
