# Satu konten menampilkan beberapa produk (join table `content_products`)

Tanggal: 2026-08-26
Status: Diterima (direvisi 2026-08-29 — setelah koleksi dihapus, daftar produk ini menjadi sumber
caption langsung, lihat [ADR-0012](0012-task-langsung-ke-content-tanpa-koleksi.md)). **Menggantikan
bagian pemetaan satu-foto-satu-produk** dari [ADR-0001](0001-foto-snapshot-produk.md); prinsip
snapshot identitas produknya tetap berlaku.

> **Revisi 2026-08-29.** Daftar produk Content kini dipakai langsung saat payload task dibuat:
> `{produk}` = seluruh nama produk berurutan digabung koma, `{link}` = Link Efektif **Produk
> Utama** (position 1). Untuk Content carousel, slide ke-N dipasangkan ke produk ke-N dan slide
> yang melebihi jumlah produk jatuh ke Produk Utama, sehingga setiap foto tetap membawa link
> affiliate yang valid.

## Konteks

Kebutuhan nyata konten affiliate: satu konten sering menampilkan lebih dari satu produk sekaligus (carousel mix & match, reel haul, single photo bundling). Model lama hanya menampung paling banyak satu produk — disimpan sebagai enam kolom snapshot langsung di tabel `contents` (dulu `photos`) (`product_id`, `product_name`, `brand`, `shopee_link`, `tiktok_link`, `affiliate_link`, lihat ADR-0001). Menambah kolom kedua/ketiga bukan solusi karena jumlah produk per konten tidak terbatas.

## Keputusan

> **Penamaan di layar (2026-09-02):** Label yang tampil memakai awalan `Affiliate - `
> (`Affiliate - Link Shopee`, `Affiliate - Akun Shopee`, dst.), diatur di
> [ADR-0017](0017-penamaan-kolom-affiliate.md). Istilah di bawah ini tetap konsep domain.

1. **Tabel relasi `content_products`** menjadi satu-satunya sumber kebenaran produk yang ditampilkan sebuah item library:

   | Kolom | Catatan |
   |---|---|
   | `content_id` (dulu `photo_id`) | FK `contents.id` ON DELETE CASCADE — hapus konten ikut menghapus relasinya |
   | `product_id` | NULLABLE FK `products.id` ON DELETE SET NULL — produk registry terhapus, baris + snapshot selamat |
   | `position` | urutan tampil; **position 1 = Produk Utama** |
   | `product_name`, `brand` | snapshot identitas saat link |
   | `shopee_link`, `tiktok_link` | snapshot link katalog saat link |
   | `affiliate_link` | mirror `shopee_link` (helper kompatibilitas) |

2. **Snapshot pindah lokasi, bukan berubah prinsip.** ADR-0001 (identitas & link produk dibekukan saat momen link) tetap berlaku — snapshot-nya kini hidup di baris relasi, bukan kolom foto. Enam kolom lama di-backfill (masing-masing jadi satu baris position 1) lalu di-drop; migrasi 0016.
3. **Produk wajib ≥1 untuk semua jenis konten.** Mode legacy foto-tanpa-produk dihapus dari alur upload; konten lama yang tak punya produk dibiarkan tanpa baris join (label fallback Judul → ID Content).
4. **Payload agent TIDAK berubah bentuk.** `{link}` pada Template Caption dan field top-level `affiliateLink` tetap milik Produk Utama (position 1) foto pertama Koleksi; `photos[]` per slide tetap membawa snapshot produknya masing-masing. Pemindahan caption ke domain /upload adalah fase terpisah.
5. **UI:** field Produk berupa tabel mini (kolom Produk / Link Katalog / Aksi ⋯ naik-turun-hapus) + tombol "＋ Tambah produk" berupa pencari searchable "brand · nama". Semua jenis konten memakai field yang sama.

## Konsekuensi

- Live-link override ([ADR-0003](0003-link-produk-live-dan-akun-affiliate.md)) kini resolve per baris: bila `product_id` masih menunjuk produk registry, Link Efektif live produk itu menang atas snapshot baris; **nama & brand selalu dari snapshot baris** (tidak pernah berubah mengikuti registry).
- Hapus produk registry tidak lagi butuh unlink manual — FK SET NULL membiarkan konten tetap tampil dengan snapshot terakhirnya.
- Urutan baris `position` menentukan label ("brand · product" dari Produk Utama), badge brand di grid/table, dan urutan link di payload.
