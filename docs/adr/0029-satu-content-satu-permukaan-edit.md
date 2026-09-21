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

`ContentViewSwitcher` kehilangan alasannya berdiri: subheading dihapus, tab Gallery/List
diganti tombol kembali berikon logo, dan baris kontrolnya menjadi satu baris yang
membungkus (`flex-wrap`) bersama filter. `ContentTableView` tetap ada di repo tetapi tidak
lagi dibuka dari halaman ini — konsekuensi yang diterima, dicatat supaya pembaca berikutnya
tidak mengira itu kelalaian.

**Revisi 2026-09-21: judul halaman dikembalikan.** ADR ini semula mencatat judul halaman
ikut dihapus. Operator memintanya kembali, jadi `ContentViewSwitcher` menerima `title` dan
merendernya sebagai elemen **pertama** di baris kontrol yang sama — bukan sebagai baris
terpisah di atasnya. Alasannya struktural: switcher-lah yang memiliki baris itu, sehingga
judul yang dirender halaman harus menyarangkan seluruh pohon Tabs di dalam flex box-nya
sendiri, lalu keduanya berebut wrapping. Subheading tetap tidak ada.

Kontrak `title` + `headerActions` ini dipakai bersama `ProductViewSwitcher` di halaman Brand
Product, jadi kedua halaman menyusun barisnya dengan cara yang sama: judul → switcher ikon →
search → filter → aksi di ujung kanan (`ml-auto`).


## Mengapa bukan digabung sekarang

`ProductEditPanel` menyunting satu produk, sedangkan satu Content bisa memuat beberapa
produk (satu per slide). Menggabungkannya menuntut tab Edit punya konsep "produk yang
sedang disorot" yang belum ada di domain. Itu pekerjaan tersendiri, bukan tambahan.
