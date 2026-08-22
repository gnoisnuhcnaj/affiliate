# 02 — Rewrite drawer ke Drawer vaul + view/edit mode + API nyata

Status: resolved

**What to build:** Rewrite `product-detail-drawer.tsx`:

1. Ganti `Sheet side="bottom"` → `Drawer`/`DrawerContent` (vaul, `components/ui/drawer.tsx`) — handle drag asli, swipe-to-dismiss.
2. Lebar = lebar kartu carousel (`w-[min(600px,calc(100%-32px))] mx-auto`), tinggi konten (`h-auto`, tanpa fixed height).
3. Hapus handle palsu custom div; pakai handle bawaan.
4. Layout isi: shadcn `Field`/`FieldGroup`/`FieldLabel` (pola `gallery-upload-sheet.tsx`). Hapus brand dobel (span+Badge → satu tampilan).
5. **View mode**: field read-only + tombol Salin per link (Shopee & TikTok bila ada) + Ditambahkan (tanggal).
6. **Edit mode** (trigger tombol Edit di footer): Nama Produk / Brand / PIC jadi Input; validasi pola repo (`attempted` flag + `FieldError`, tombol tidak disabled saat idle); Simpan → `PATCH /api/photos/:id {productName, brand, picName}`; sukses → toast + kembali view mode + callback refresh data parent.
7. Link Shopee/TikTok **selalu read-only** di kedua mode (keputusan D6, ADR-0001 snapshot domain).
8. Tombol Hapus di footer → buka AlertDialog konfirmasi → `DELETE /api/photos/:id` → tutup drawer + refresh.

**Blocked by:** —

- [x] Drawer vaul dengan handle asli, drag/swipe menutup
- [x] Lebar identik kartu, tinggi pas konten
- [x] View/edit mode berfungsi, PATCH persist
- [x] Validasi attempted + FieldError
- [x] Hapus via AlertDialog + DELETE persist
- [x] Brand tidak dobel

## Comments

**2026-08-22 (spec review):** Untuk foto yang ter-link produk, Nama Produk & Brand kini read-only di edit mode (display mengikuti registry — mengeditnya di foto akan diam-diam tertimpa registry saat refresh). Hanya PIC yang editable; hint menjelaskan. Ini rekonsiliasi AC "Simpan persist" dengan keputusan D6 + ADR-0001.
