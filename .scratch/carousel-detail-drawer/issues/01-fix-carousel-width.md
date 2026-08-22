# 01 — Fix lebar kartu carousel (600px di desktop)

Status: resolved

**What to build:** `DialogContent` default (`ui/dialog.tsx:64`) membawa `sm:max-w-sm` (384px) yang menimpa `max-w-[600px]` tanpa prefix di `product-carousel-modal.tsx`. Tambahkan `sm:max-w-[600px]` pada className DialogContent modal carousel sehingga desktop menampilkan kartu 600px sesuai niat desain. Mobile tetap `max-w-[calc(100%-2rem)]`.

Verifikasi: ukur lebar kartu via ego-browser di viewport ≥640px → harus 600px.

- [x] Desktop: kartu 600px
- [x] Mobile: tidak berubah (full width - margin)
