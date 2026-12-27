# ADR-0101: Tidak Posting Bila Akun Aktif Tidak Terbaca

Tanggal: 2026-12-27
Status: diterima (mengubah poin 1 [ADR-0093](0093-upload-hp-gagal-sebelum-terbit-bila-tidak-lengkap.md))

## Konteks

Kalibrasi Shopee pertama di HP asli (Galaxy A30) menunjukkan tiga hal:

- Shopee sering terbuka langsung di siaran langsung tab **Live & Video**. Layar itu kadang gagal dibaca (`failed to dump UI ... no XML content`), kadang hanya mengembalikan elemen `com.android.systemui`, dan bila terbaca pun bilah menu bawahnya tidak ikut. Tab Saya jadi tidak ditemukan.
- Bila tab Profil tidak ditemukan, pemeriksaan akun dianggap lolos dan upload tetap berjalan.
- Shopee menulis username tanpa `@` (`labelUserName`), sedangkan pembanding hanya mengenali `@handle`. Akun Shopee yang salah tidak pernah terdeteksi.

Pencarian produk juga menampilkan toko lain dengan nama produk yang sama, dan judul pertama yang mirip langsung dipilih.

## Keputusan

1. **Upload, keranjang, dan komentar berhenti sebelum terbit** bila nama akun pada halaman Profil TikTok, Instagram, atau Shopee tidak terbaca → `account_unverified`. Hanya nama milik akun itu sendiri yang dihitung; bio bisa menyebut akun lain. Pertanyaan aplikasi yang menutupi profil (misalnya akses teman Facebook di TikTok) ditolak dulu. Aplikasi dibuka ulang sekali sebelum menyerah. Layar terkunci dan aplikasi belum login dilaporkan dengan alasannya sendiri. Facebook tetap dikecualikan.
2. **Shopee dibandingkan lewat `labelUserName`**, yang hanya ada di halaman Saya, atau elemen lain dari kalibrasi peran `profileHandle`.
3. **Keluar dari siaran Live dengan satu BACK.** Di HP asli, 2 dari 2 percobaan sampai ke Beranda lengkap dengan bilah menu. Tidak ada koordinat buta, karena letak yang sama di siaran adalah tombol lain. BACK tidak diulang karena bisa keluar dari aplikasi.
4. **Layar yang hanya berisi elemen `systemui` dianggap belum terbaca** dan dibaca ulang (terjadi di Shopee dan TikTok), juga di mesin Alur HP, supaya langkah opsional tidak terlewat.
5. **Produk Shopee dicari bersama mereknya**, lalu dipilih judul dengan kata cocok terbanyak. Judul yang dipilih ditampilkan di langkah kalibrasi.

## Konsekuensi

- Username Shopee di registry harus sama dengan username di aplikasi, bukan nama toko.
- Bila tampilan Profil berubah, upload platform itu berhenti dengan pesan jelas. Perbaikannya lewat kalibrasi peran `profileTab`, tanpa rilis.
- Bila produk merek itu tidak muncul sama sekali, produk toko lain dengan separuh kata cocok masih bisa terpilih; judulnya perlu dilihat saat uji kalibrasi.
