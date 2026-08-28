# Foto produk tambahan disimpan terpisah dari gallery, bukan di tabel `photos`

Tanggal: 2026-08-24
Status: diterima

## Konteks

Register Produk kini menerima beberapa foto: slot pertama menjadi **Cover** (`products.photoFilename`, slide 1) dan sisanya menjadi slide 2..N dengan urutan yang dikurasi lewat drag & drop di dialog. Muncul pertanyaan: di mana foto-foto tambahan itu disimpan?

## Keputusan

Tabel baru **`product_photos`** (FK cascade ke products, kolom `position` int). Foto tambahan adalah **aset khusus produk** — mereka TIDAK masuk halaman Content (gallery).

Urutan slot carousel Brand Product menjadi:

```
[cover (products.photoFilename), ...product_photos by position]
```

**Revisi 2026-08-25:** gallery photos yang di-link ke produk TIDAK lagi di-append sebagai slide carousel. Keputusan user: foto Content adalah pool aset terpisah yang di-upload lewat alurnya sendiri — link foto→produk tetap dipakai untuk identitas + sumber link affiliate payload agent, tapi tidak menyisipkan foto ke strip produk. Semua slot strip kini milik produk sehingga semuanya bisa didrag & drop (tidak ada lagi slot pinned).

## Alternatif yang ditolak

- **Baris `photos` dengan productId** — bocor ke dua tempat sekaligus: halaman Content me-render semua baris `photos`, dan `app/brand-product/page.tsx` menjadikan semua `photos.productId` sebagai varian carousel (cover bakal dobel). Menambah penanda "khusus produk" berarti menyuntik logika filter baru ke semua konsumen tabel photos.
- **Kolom JSON/array di products** — kehilangan integritas FK + cascade yang diandalkan alur hapus produk, dan tidak punya preseden ordering seperti `collection_contents.position`.

## Konsekuensi

- Hapus produk → rows `product_photos` cascade otomatis; objek storage-nya dihapus best-effort di route DELETE (sudah ada pola yang sama untuk cover).
- POST `/api/products` menerima field FormData `extraPhotos` berulang (urutan append = urutan slide); tanpa field itu perilaku lama utuh (`seed-demo.ts` tak tersentuh).
- Edit produk pasca-registrasi (tambah/hapus/reorder foto) belum didukung — hanya saat registrasi.
