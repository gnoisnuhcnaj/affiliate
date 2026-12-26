# 05 — Pilih akun mesin dari dropdown, bukan tempel id

**What to build:** Dialog sambung jadi dua tahap — pilih **mesin** (disaring per platform), lalu
pilih **akun** di mesin itu dari `GET /api/engines/[providerId]/accounts`. Kolom "Mesin" menjadi
kontrol yang bisa diklik. Dialog kunci mesin (admin) untuk memasang kunci.

`listIntegrations()` sudah ada sejak 2026-09-04 dan **tidak punya caller produksi** — hanya dipakai
memvalidasi mapping yang sudah ada. Kemampuan untuk memilih sudah ada; yang belum dipakai.

**Blocked by:** 03, 04

**Status:** superseded (2026-12-24) — ADR-0035/0036, nama jadi automate-tools

- [ ] `listEngineAccounts` mengembalikan union terdisriminated; `engine_error` **tidak punya field
      berbentuk akun sama sekali**, sehingga secara fisik tidak bisa dirender sebagai daftar kosong
- [ ] `unconfigured` ≠ `engine_error` — "belum ada kunci" dan "kunci salah/mesin mati" beda
      perbaikan, seperti `unknown` ≠ `broken` di Status Koneksi Automate Tools
- [ ] `platform_unsupported` dijawab **sebelum** client dibangun — nol panggilan jaringan, dan Akun
      Shopee tidak pernah menyebabkan perjalanan bolak-balik ke PostNify
- [ ] Dialog: Select mesin (hanya `providersForPlatform(platform)`), lalu Select akun yang di-fetch
      **saat dialog dibuka** supaya ikut segar setelah kunci diganti
- [ ] Kedua Select memakai `markTouched()` — memang untuk kontrol tanpa fase ketik
- [ ] Tombol simpan **tidak pernah** disabled karena field kosong: klik → `attempted` → `FieldError`
- [ ] Platform tanpa mesin capable menampilkan penjelasan (ReUI `Alert`), **bukan** dropdown yang
      diam-diam dinonaktifkan — dropdown kosong dibaca sebagai "mesin ini tidak punya akun"
- [ ] Badge klik pakai shadcn `Button` + `Tooltip`, bukan `Badge asChild` (hover-nya
      anchor-scoped, jadi di `<button>` tidak ada affordance) dan bukan trigger per baris (N dialog)
- [ ] Refresh lewat `void load()` — file ini tidak pernah memakai `router.refresh()`

## Konsekuensi yang harus dicatat

Input `integrationId` dihapus, jadi **tidak ada lagi cara menyambungkan Akun yang akun mesinnya
tidak terdaftar**. Kalau ini menggigit, perbaikannya satu flag — checkbox "tampilkan semua akun
mesin" yang meminta ulang tanpa filter platform — **bukan** kembali ke teks bebas. Teks bebas
itulah yang memungkinkan id platform-salah ditempel di tempat pertama.

## Comments

- 2026-12-24: pemilihan akun/kanal dari aplikasi (ADR-0036, 0038, 0040). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
