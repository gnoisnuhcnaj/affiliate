# 05 — Pembentukan antrean otomatis dan penutupan celah lapor

**What to build:** Baris antrean terbentuk sendiri dari Content yang sudah punya unggahan
TikTok, tanpa dirakit manual. Link TikTok menjadi wajib saat membuat Content, dan Content lama
yang belum punya link muncul sekali untuk diisi retroaktif.

**Blocked by:** 03 — Schema dan API antrean

**Status:** resolved

- [ ] Membuat Content mewajibkan link unggahan TikTok dan Akun TikTok, untuk semua jenis
- [ ] Validasi mengikuti aturan repo: tombol tidak disabled karena field kosong; klik menandai `attempted` lalu menampilkan FieldError per field yang kurang
- [ ] Unggahan TikTok tercipta bersamaan dengan Content, sehingga tidak ada lagi langkah lapor terpisah untuk TikTok
- [ ] Baris antrean terbentuk otomatis untuk Content yang punya unggahan TikTok dan belum punya unggahan di platform tujuan
- [ ] Content lama tanpa link TikTok muncul sekali sebagai baris yang terblokir, dengan jalan cepat untuk mengisinya
- [ ] Setelah diisi, baris terblokir itu tidak muncul lagi — antrean menyusut, bukan menumpuk
- [ ] Menghapus Content ditolak selama masih punya baris antrean aktif, dengan pesan yang menyebutkan alasannya
- [ ] Menghapus Content tidak pernah membatalkan antrean secara diam-diam
- [ ] `pnpm test` hijau

## Comments

- **Ini menutup celah yang tidak bisa ditambal dengan deteksi.** Dari dalam sistem, Content
  yang belum diunggah ke TikTok dan Content yang sudah diunggah tapi belum dilaporkan
  **tampak identik** — keduanya tidak punya baris Unggahan TikTok. Tidak ada query yang bisa
  membedakannya. Menjadikan link TikTok bagian dari pembuatan Content adalah satu-satunya
  cara yang benar-benar menutupnya.
- **Pertimbangkan beban form**: mewajibkan link TikTok membuat + New Content lebih berat.
  Itu harga yang disengaja — dibayar sekali saat membuat, untuk menghilangkan pekerjaan
  menebak-nebak yang berulang.
- **Penolakan hapus** konsisten dengan aturan RESTRICT yang sudah berlaku pada Unggahan.
  Membatalkan antrean secara diam-diam akan menghapus persetujuan yang sudah diambil tanpa
  jejak.
- Backfill Content lama adalah pekerjaan satu kali. Pastikan ia benar-benar menyusut: bila
  baris terblokir muncul terus setelah diisi, berarti ada yang salah pada kondisi
  pembentukannya.
