# Satu Content, satu permukaan edit: ContentEditPanel di dalam tab Edit

Tanggal: 2026-09-18
Status: diterima

## Konteks

Sebelum ini ada **dua** permukaan edit yang menyunting hal berbeda, dan namanya tidak
mengatakan bedanya:

- `ProductDetailDrawer` — dibuka tombol Edit di carousel. Menyunting **satu Content**:
  Metode Creation, daftar produk, Date/PIC Register, dan Hapus.
- `ProductEditPanel` — hanya hidup di halaman Brand Product. Menyunting **satu Produk
  registry**: brand, nama, Link Produk Langsung, Link Affiliate, PIC.

Operator yang menekan "Edit" pada sebuah Content mendapat drawer yang menyunting Content,
tetapi namanya membuatnya mudah tertukar dengan panel Produk — dan halaman Brand Product
memakai kata "Edit" untuk hal yang sama sekali lain.

## Keputusan

Di dalam Workspace (ADR-0028), tab Edit menampung **`ContentEditPanel`** — nama baru untuk
`ProductDetailDrawer` yang dipindahkan dari drawer menjadi panel, karena itu yang sebenarnya
ia sunting. Tombol Edit di kartu carousel dihapus; tab Edit menggantikannya.

`ProductEditPanel` **tetap** di halaman Brand Product. Keduanya tidak digabung.

Penamaan yang memisahkan keduanya mengikat: **Content** vs **Produk** adalah dua entitas
berbeda di glosarium, dan menyatukannya di satu layar sebelum tab Edit-nya sendiri stabil
akan mencampur dua pekerjaan. Menggabungkannya kelak adalah keputusan tersendiri.

## Yang dibongkar

`ContentViewSwitcher` kehilangan alasannya berdiri: judul halaman dan subheading dihapus,
tab Gallery/List diganti tombol kembali berikon logo, dan baris kontrolnya menjadi satu
baris yang membungkus (`flex-wrap`) bersama filter. `ContentTableView` tetap ada di repo
tetapi tidak lagi dibuka dari halaman ini — konsekuensi yang diterima, dicatat supaya
pembaca berikutnya tidak mengira itu kelalaian.

## Mengapa bukan digabung sekarang

`ProductEditPanel` menyunting satu produk, sedangkan satu Content bisa memuat beberapa
produk (satu per slide). Menggabungkannya menuntut tab Edit punya konsep "produk yang
sedang disorot" yang belum ada di domain. Itu pekerjaan tersendiri, bukan tambahan.
