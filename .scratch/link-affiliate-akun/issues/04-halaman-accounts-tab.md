# 04 — Halaman /accounts dua tab: Akun Threads + Akun Affiliate

Status: superseded (2026-08-30) — ADR-0009
Blocked by: 02

## Tujuan

Satu halaman manajemen semua akun. Tab shadcn Tabs; nav label sidebar tetap "Akun Hermes"→ diganti "Akun".

## Pekerjaan

1. `app/accounts/page.tsx`: bungkus konten existing dalam `Tabs defaultValue="threads"`:
   - Tab "Akun Threads": grid kartu existing apa adanya.
   - Tab "Akun Affiliate": daftar dari `/api/affiliate-accounts` — baris/kartu `[nama] [badge platform] [badge status aktif/paused]`; header deskriptif singkat ("Pemilik link affiliate per program; komisi cair ke sini").
   - Dialog tambah (`new-affiliate-account-dialog.tsx`, pola new-account-dialog + validasi attempted/FieldError): nama (Input wajib), platform (Select shopee/tiktok wajib), catatan opsional.
   - Aksi per akun (pola account-actions): Pause/Aktifkan (PATCH), Hapus → AlertDialog yang menyebut jumlah link afiliasi produk yang ikut terhapus (dari response DELETE 02; konfirmasi dulu via GET detail/count sebelum dialog dibuka, atau tampilkan setelah gagal — pilih yang sederhana: hitung count via endpoint list links atau sertakan di GET list). Toast hasil.
2. Sidebar `app-sidebar.tsx`: label "Akun Hermes" → "Akun".
3. Semua komponen 100% shadcn/ui native; AlertDialog untuk destruktif; sonner toast.

## Acceptance

- Browser QC via ego-browser task space `Affiliate-QC` (DOM assertion, screenshot sekali di akhir; tutup semua tab): tambah akun, pause, hapus dengan konfirmasi cascade.
- `pnpm lint` bersih untuk file tersentuh.

## Comments

- Tidak pernah dikerjakan, dan desainnya dibatalkan: ADR-0009 menetapkan /accounts sebagai
  SATU tabel Registry Akun tanpa tab (lihat `.scratch/account-registry/issues/02`). Tab
  "Akun Affiliate" tidak lagi diperlukan karena Akun Affiliate = baris registry ber-platform
  shopee/tiktok.
