# Carousel Detail Drawer (Edit Produk dari Carousel)

**Status:** resolved (2026-12-24)
**Created:** 2026-08-22
**Last Updated:** 2026-08-22

---

## 📋 Overview

Menyambungkan detail-produk drawer yang selama ini *dead code* (`product-detail-drawer.tsx`, tidak pernah di-import) ke carousel modal gallery — diganti dari `Sheet` (Radix, tidak bisa drag) menjadi **`Drawer` vaul native shadcn** yang punya handle drag asli + swipe-to-dismiss, lalu wire semua aksinya ke API sungguhan.

Hasil grilling 2026-08-22 (semua keputusan terkonfirmasi user).

---

## 🔍 Temuan Awal (fakta kode)

1. `ProductDetailDrawer` **tidak pernah di-import** oleh komponen mana pun sejak commit `1676cab` — tiket 4 di `.scratch/product-carousel-modal/` memang masih Pending.
2. Sheet lama pakai `Sheet side="bottom"` + **handle palsu** (div dekoratif). Radix Sheet memang **tidak mendukung drag/swipe** — bukan bug.
3. Komponen `Drawer` (vaul) sudah ada di `components/ui/drawer.tsx`, belum pernah dipakai.
4. **Bug lebar kartu carousel:** `DialogContent` default punya `sm:max-w-sm` (384px) di `ui/dialog.tsx:64`; modal cuma set `max-w-[600px]` tanpa prefix `sm:` → kartu aktual 384px, bukan 600px sesuai niat desain.
5. Brand tampil dobel di drawer lama (span + Badge berdampingan).
6. Tombol Hapus/Edit di drawer lama masih simulasi (`setTimeout`) padahal `PATCH /api/photos/[id]` dan `DELETE /api/photos/[id]` sudah live.

---

## 🎯 Keputusan Desain (terkunci via grilling)

| # | Keputusan |
|---|---|
| D1 | Fix lebar kartu carousel → desktop tampil `sm:max-w-[600px]` (niat desain asli) |
| D2 | Ganti primitive: `Sheet` → **`Drawer` vaul** (native shadcn, drag handle asli, swipe-to-close) |
| D3 | Tombol **"Edit"** di kanan-bawah kartu membuka drawer (menggantikan tombol "Hapus Foto"); lebar drawer = lebar kartu |
| D4 | Tinggi drawer mengikuti konten (`h-auto` + cap `max-h`), layout isi pakai shadcn `Field` |
| D5 | Mode **view dulu**: read-only + Salin link; tombol Edit di dalam drawer mengubah field jadi form + Simpan |
| D6 | Yang editable: **Nama Produk, Brand, PIC saja**. Link Shopee/TikTok **selalu read-only** |
| D7 | Hapus foto pindah ke drawer → AlertDialog konfirmasi → `DELETE /api/photos/:id` |
| D8 | Bonus fix sekalian: brand dobel dihapus; edit & hapus wired ke API sungguhan |

### Alasan D6 (link read-only)

Domain snapshot (ADR-0001): foto ter-link produk mewarisi link dari produk terdaftar; link efektif agent di-resolve via `effectiveAffiliateLink`. Membiarkan edit link langsung di foto membuat dua sumber kebenaran. User memilih opsi "aman saja".

---

## 🧱 Rancangan Implementasi

### Alur interaksi

```
Carousel slide ── klik "Edit" (kanan-bawah) ──► Drawer naik dari bawah
   Drawer (view mode):
     - Field: Nama Produk / Brand / PIC / Shopee Link [Salin] / TikTok Link [Salin] / Ditambahkan
     - Footer: [Batal] [Hapus] [Edit]
   Drawer (edit mode):
     - Nama Produk / Brand / PIC jadi Input (validasi attempted + FieldError)
     - Link tetap read-only
     - Footer: [Batal] [Simpan]  → PATCH /api/photos/:id {productName, brand, picName}
   Hapus → AlertDialog "Hapus foto ini?" → DELETE /api/photos/:id → tutup drawer + router.refresh()
```

### File

| File | Aksi |
|---|---|
| `components/product-carousel-modal.tsx` | Fix width; ganti tombol Hapus Foto → Edit; render drawer; state hapus pindah ke sini? (lihat tiket 03) |
| `components/product-detail-drawer.tsx` | Rewrite: Drawer vaul + Field layout + view/edit mode + API calls |
| `components/gallery-grid.tsx` | Sederhanakan: onDeleteClick tidak lagi membuka AlertDialog dari grid (pindah ke drawer); grid tetap butuh AlertDialog untuk... cek tiket |

### Kontrak data

`ProductForCarousel` sudah punya semua field yang dibutuhkan (`productName`, `brand`, `picName`, plus `affiliateLink` dari `GalleryPhoto`). TikTok link perlu ditambahkan ke mapping jika tersedia — cek `mapPhotosToCarouselProducts`.

---

## ✅ Acceptance Criteria

- [ ] Kartu carousel tampil 600px di desktop (≥640px viewport)
- [ ] Klik "Edit" → drawer naik dengan animasi, **handle bisa di-drag** untuk menutup
- [ ] Swipe ke bawah pada konten juga menutup drawer
- [ ] Lebar drawer identik dengan lebar kartu carousel
- [ ] Tinggi drawer pas konten, tidak ada ruang kosong berlebih
- [ ] Salin link bekerja (toast sukses) untuk kedua link
- [ ] Edit → Simpan persist ke DB (refresh halaman tetap berubah), hanya 3 field
- [ ] Validasi form: submit kosong → FieldError per field, tombol tidak disabled-semua (aturan repo)
- [ ] Hapus → AlertDialog → foto hilang dari grid + storage
- [ ] Tidak ada brand dobel
- [ ] `pnpm test` hijau, lint bersih
- [ ] Browser QC screenshot terdokumentasi

---

## 📝 Notes

- Aturan keras repo: 100% komponen native shadcn — Drawer vaul adalah pengecualian resmi yang justru *lebih* patuh daripada handle custom div.
- QC pakai ego-browser (checklist di `.claude/CLAUDE.md`).
- Drag/swipe sulit di-automate penuh; verifikasi minimal: handle terlihat, drawer tertutup saat `DrawerClose` diklik, dan gesture swipe disimulasikan via CDP mouse events bila memungkinkan.

## Comments

- 2026-12-24: semua tiket (01–04) selesai; `components/product-detail-drawer.tsx` dipakai carousel. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
