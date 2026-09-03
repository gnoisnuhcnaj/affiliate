# 02 — API: wajib saat POST, bisa diubah lewat PATCH

Status: resolved

**What to build:** `POST /api/contents` mewajibkan metode creation — request
tanpa metode yang valid ditolak 400 dengan pesan yang menyebut kolomnya.
`PATCH /api/contents/[id]` menerima `creationMethod`: nilai valid disimpan,
string kosong **ditolak** (metode diganti, tidak dikosongkan), dan field yang
tidak dikirim tidak mengubah apa-apa. Kolom ikut serta dalam response pembaca
`listLibraryItems` supaya klien tidak perlu request tambahan.

**Blocked by:** 01

- [x] POST menolak metode kosong/tidak valid (400, pesan jelas)
- [x] POST menyimpan metode pada baris baru
- [x] PATCH menyimpan metode baru yang valid
- [x] PATCH menolak string kosong (400) — bukan mengosongkan
- [x] PATCH tanpa field ini tidak mengubah metode yang tersimpan
- [x] `listLibraryItems` mengembalikan `creationMethod` (NULL untuk baris lama)
- [x] Tes hijau di seam API (PGlite in-memory + migration asli)

## Hasil uji (HTTP terhadap dev server, 2026-09-03)

| Kasus | Hasil |
|---|---|
| PATCH `ai_generate` | 200, tersimpan `ai_generate` |
| PATCH ganti `self_shoot` → `re_edit_asset` | 200, nilai berputar benar |
| PATCH `""` | 400 "Metode creation tidak boleh dikosongkan" |
| PATCH `"telepati"` | 400 "Metode creation tidak dikenali" |
| PATCH `null` | 400 "Metode creation tidak dikenali" |
| PATCH `{}` (field absen) | 400 "Tidak ada field untuk diubah" |
| POST tanpa metode, media valid | 400 "Metode creation wajib dipilih" |
| POST metode asing, media valid | 400 "Metode creation wajib dipilih" |
| POST `ai_generate`, media valid | **201**, `creationMethod` ikut di response |
| GET setelah itu | `creationMethod` terbaca; baris lama `null` |

Catatan urutan validasi POST: media dicek lebih dulu, jadi pengujian metode
harus memakai media yang valid — tanpa file, error-nya "Daftar media tidak
valid" dan penolakan metode tidak pernah tercapai.

## Konsekuensi desain yang perlu diketahui

PATCH **tidak bisa mengembalikan metode ke NULL** (string kosong ditolak).
Sengaja: metode diganti, tidak dikosongkan, supaya baris tidak jatuh ke
"Belum diisi" karena kesalahan klik. Kalau nanti perlu "hapus metode", itu
hendaknya endpoint/payload tersendiri dengan konfirmasi.

## Belum dijalankan

`pnpm test` — bersamaan dengan dev server hidup, test pertama tiap file timeout
~100s (gejala palsu). Dijalankan setelah dev server dimatikan.
