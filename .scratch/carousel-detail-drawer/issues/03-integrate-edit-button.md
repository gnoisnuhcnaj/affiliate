# 03 — Integrasi tombol Edit ke carousel modal

Status: resolved

**What to build:** Di `product-carousel-modal.tsx`:

1. Ganti tombol "Hapus Foto" (kanan-bawah kartu) dengan tombol **"Edit"** yang membuka drawer baru (tiket 02).
2. Render `ProductDetailDrawer` di dalam modal, state `drawerPhoto` + `open`.
3. Alur hapus pindah ke drawer → prop `onDeleted` dari parent (`gallery-grid.tsx`) memicu `router.refresh()` dan menutup modal carousel (foto sudah tidak ada).
4. Sederhanakan `gallery-grid.tsx`: hapus wiring AlertDialog-hapus-dari-carousel jika sudah tidak terpakai dari jalur carousel (grid tetap punya alur hapusnya sendiri bila masih dipakai tempat lain).

**Blocked by:** 02

- [x] Tombol Edit membuka drawer
- [x] Hapus dari drawer menutup carousel + grid ter-refresh
- [x] Tidak ada dead code tersisa (AlertDialog carousel lama dibersihkan bila yatim)

## Comments

**2026-08-22 (spec review):** Delete kini selalu menutup seluruh modal carousel (sesuai tiket, bukan mencoba stay-open). Cache `carouselProducts` state diganti `useMemo` sehingga slide terhapus benar-benar hilang setelah `router.refresh()`.
