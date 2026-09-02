# Penamaan kolom affiliate: awalan "Affiliate - "

Tanggal: 2026-09-02
Status: diterima

## Konteks

Tabel Brand Product menampilkan dua jenis link untuk platform yang sama:

- **Link Produk Langsung** — URL katalog tanpa tracking. Tidak menghasilkan komisi.
- **Link Affiliate** — URL terlacak. Komisinya masuk ke satu Akun Affiliate.

Keduanya bisa berdampingan di satu baris, dan kolom-kolomnya duduk bersebelahan.
Header lamanya — `Link Affiliate Shopee` dan `Akun Shopee` — menimbulkan dua
kekeliruan yang berbeda:

1. **`Akun Shopee` terbaca sebagai login.** Padahal maksudnya pemilik link
   affiliate (penerima komisi). Di aplikasi ini "Akun" sudah berarti entitas
   registry berisi username dan password (ADR-0009), jadi kata itu mengarah ke
   pengertian yang salah.
2. **`Link Affiliate Shopee` vs `Link produk Shopee`** hanya dibedakan oleh satu
   kata yang mudah terlewat saat memindai baris. Salah baca di sini bukan
   masalah kosmetik: memilih link yang salah berarti komisi tidak tercatat.

Penamaan juga tidak seragam antar layar — tabel memakai "Link Affiliate", drawer
dan toast memakai "link afiliasi" (ejaan Indonesia), dialog register memakai
campuran keduanya. Operator yang berpindah layar melihat istilah yang berbeda
untuk hal yang sama.

## Keputusan

1. **Semua label affiliate di layar memakai awalan `Affiliate - `**, diikuti
   jenis lalu platform:
   - `Affiliate - Link Shopee` / `Affiliate - Link TikTok`
   - `Affiliate - Akun Shopee` / `Affiliate - Akun TikTok`
2. **Satu sumber untuk label itu**: `lib/affiliate-labels.ts`
   (`affiliateLinkLabel`, `affiliateAccountLabel`, `affiliatePlatformName`).
   Tidak ada komponen yang menulis literal "Affiliate - Link …" sendiri, sehingga
   perubahan ejaan cukup di satu berkas.
3. **Ejaan seragam "affiliate"** untuk nama yang tampil di layar — kolom, label
   field, toast, judul konfirmasi, dan pesan error API. Kata sifat dalam kalimat
   biasa (mis. "tanpa tracking afiliasi") tetap mengikuti kaidah bahasanya.
4. **Istilah domain tidak berubah.** Glosarium (CONTEXT.md) dan ADR tetap
   memakai "Link Affiliate" / "Akun Affiliate" sebagai *konsep*; ADR ini hanya
   mengatur apa yang dibaca pengguna di layar.
5. **Tabel Brand Product juga menampilkan kedua Link Produk Langsung**
   (`Link produk Shopee`, `Link produk TikTok`) — bukan hanya link affiliate.
   Tanpa kolom itu, tidak ada cara melihat ke mana komentar jatuh ketika link
   affiliate belum terdaftar.
6. **Label kolom wajib membedakan link dan pemiliknya**, dan `tests/affiliate-labels.test.ts`
   menguncinya: bila awalan dihapus, atau bila label link dan akun menjadi sama,
   test gagal.
7. **Tidak ada tombol Hapus untuk link affiliate — untuk peran apa pun.** Yang
   tersedia hanya mengisi dan mengganti. Alasannya operasional, bukan teknis:
   link affiliate adalah sumber komisi, dan tombol hapus memberi cara
   menghilangkannya lebih cepat daripada cara memperbaikinya. Kesalahan yang
   mungkin terjadi (salah tempel link) sudah tertangani oleh Ganti — menimpa
   baris yang sama, tanpa pernah mengosongkannya.
   - Konsekuensi yang disadari: sebuah link tidak bisa lagi dikembalikan ke
     keadaan kosong (`—`) dari drawer. Bila benar-benar perlu, jalannya lewat
     halaman Akun — menghapus Akun Affiliate menghapus linknya di semua produk
     (`product_affiliate_links.affiliateAccountId` → `onDelete: 'cascade'`).
   - Aksi di drawer tetap terikat hak: **+ Tambah** dan **Ganti** hanya muncul
     bila `canEditAffiliateLinks`, sedangkan **Salin** tersedia untuk semua
     karena ia tidak mengubah apa pun.
   - `tests/affiliate-link-section.test.ts` mengunci bahwa `setDeletingPlatform`,
     `deleteLink`, dan pemanggil `DELETE` tidak ada di berkas itu lagi — supaya
     tombol ini tidak ditambahkan kembali tanpa sengaja.

## Konsekuensi

- Tabel Brand Product bertambah dua kolom (link produk) ditambah kolom Aksi,
  sehingga butuh ruang horizontal lebih. Pembungkus tabel sudah `overflow-x-auto`,
  jadi kolomnya bergeser, tidak terpotong — berbeda dengan tabel Tim yang
  `overflow-hidden` (catatan: itu penyebab kolom hak affiliate pernah dianggap
  hilang).
- Ada test yang memeriksa **teks sumber komponen** (`tests/affiliate-link-section.test.ts`).
  Mengubah kalimat konfirmasi akan menggagalkannya. Itu disengaja — test itu
  menjaga agar konfirmasi tetap menyebut akibat, bukan sekadar "yakin?".
- Kolom Aksi bertombol **Lengkapi** yang membuka drawer detail langsung (melewati
  carousel yang dibuka klik baris). Tombolnya memakai predikat yang sama dengan
  gate server (`canEditAffiliateLinks` di `lib/pages.ts`), jadi tidak pernah
  mengarahkan ke submit yang akan ditolak 403.

## Alternatif yang ditolak

- **Tanpa awalan, hanya "Link Shopee" vs "Link produk Shopee"**: hemat ruang,
  tetapi perbedaan satu kata persis yang sudah menimbulkan kekeliruan.
- **Singkatan ("Aff. Link Shopee")**: lebih pendek untuk tabel yang makin lebar,
  tetapi menambah istilah baru yang harus dipelajari dan tidak muncul di glosarium.
- **Mengubah istilah domain di CONTEXT.md dan ADR-0003/0008**: ditolak untuk
  penamaan ini. Dokumen keputusan memakai istilah konseptual; mengubahnya demi
  label kolom akan membuat ADR sulit dibaca sebagai sejarah keputusan.
