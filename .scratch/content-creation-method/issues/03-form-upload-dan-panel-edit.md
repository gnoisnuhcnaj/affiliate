# 03 — Form upload dan panel edit content

Status: resolved

**What to build:** form **+ New Content** mendapat dropdown Metode Creation
menggunakan shadcn `Select`, sejajar dengan field PIC dan Produk yang sudah ada.
Mengikuti aturan repo: tombol submit **tidak** di-disable karena field belum
lengkap — klik diterima, lalu `FieldError` muncul di field yang kurang (pola
`gallery-upload-sheet` + `new-product-dialog`). Panel edit content (PATCH) juga
mendapat dropdown yang sama, agar metode bisa dikoreksi setelah tersimpan.

**Blocked by:** 02

- [x] Dropdown muncul di form + New Content, opsi sesuai konstanta
- [x] Submit tanpa metode → `FieldError` di field metode, bukan tombol mati
- [x] Saat edit, dropdown menampilkan metode yang tersimpan
- [x] Panel edit content bisa mengubah metode (tersimpan nyata, teruji lewat API)
- [x] Baris dengan metode NULL menampilkan placeholder, tidak crash
- [x] QC browser: alur upload + error state + koreksi lewat panel edit

## Keputusan desain

**Posisi di form:** setelah ID Content, sebelum PIC. Metode adalah atribut
konten itu sendiri; PIC dan Produk adalah metadata penugasan.

**Panel edit SENGAJA tidak mewajibkan metode**, berbeda dengan form upload.
Panel itu adalah alat untuk melengkapi baris lama yang metodenya NULL —
me-wajibkannya justru memblokir koreksi yang menjadi tujuannya. Field tak
disentuh → kunci tidak dikirim → nilai tersimpan tidak berubah (terbukti:
`PATCH {}` → 400 "Tidak ada field untuk diubah", nilai tetap).

## Hasil QC browser (2026-09-03)

**Form + New Content**
- Urutan field: ID Content → **Metode Creation** → PIC → Produk
- Opsi: `AI Generate`, `Re-edit Asset`, `Self Shoot`
- Klik Upload dengan form kosong → muncul **"Metode creation wajib dipilih."**
  bersama error field lain; tombol Upload `disabled = false` (sesuai konvensi)
- Pilih "Self Shoot" → error metode hilang, nilai tampil di trigger

**Panel edit content (drawer)**
- Terbaca "Metode Creation | Re-edit Asset" (nilai tersimpan)
- Ganti ke AI Generate → Simpan Perubahan → UI menampilkan "AI Generate"
- **Read-back API mengonfirmasi `ai_generate`** — tersimpan nyata, bukan hanya
  state React

Catatan akses UI: mengklik kartu content membuka carousel (morph), bukan
drawer. Drawer dibuka lewat tombol **Edit** di dalam carousel.
