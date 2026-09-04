# 02 — Aturan antrean (logika murni)

**What to build:** Aturan yang menentukan baris antrean apa yang terbentuk dari satu Content,
dan bagaimana baris itu berpindah status — sebagai logika murni yang menerima klien Postnify
dari luar. Belum ada schema, belum ada halaman.

**Blocked by:** 01 — Klien Postnify

**Status:** resolved

- [ ] Baris antrean terbentuk untuk setiap Content yang sudah punya Unggahan TikTok dan belum punya Unggahan di platform tujuan
- [ ] Platform tujuan hanya Threads dan Facebook; TikTok tidak pernah jadi tujuan
- [ ] Akun tujuan diturunkan dari Akun TikTok sumber lewat username yang sama, dan id-nya disimpan eksplisit pada baris
- [ ] Caption di-render dari Template Caption global memakai fungsi render yang sudah ada; `{produk}` dan `{link}` tersubstitusi
- [ ] Seluruh produk Content ikut ke baris antrean — tidak dibatasi satu brand seperti sumber TikTok-nya
- [ ] Tanggal default hari ini memakai helper batas hari WIB yang sudah ada, bisa digeser
- [ ] Menyetujui mengirim ke mesin dan memindahkan baris `pending → progress`
- [ ] Sinkronisasi memindahkan `progress → completed` **hanya bila** status tayang **dan** URL tersedia
- [ ] Baris yang gagal menyimpan alasan dan tetap terlihat; bisa diulang dari `failed` kembali ke `progress`
- [ ] Baris Unggahan dibuat hanya setelah `completed`, membawa caption, produk, tanggal, dan URL
- [ ] Klien di-inject — test memakai klien palsu, tanpa HTTP, DOM, atau database
- [ ] Test mencakup kasus **tayang tanpa URL** (harus gagal jadi `completed`)
- [ ] Pola prior art: `quick-report.test.ts` — helper murni dengan `fetcher` di-inject
- [ ] `pnpm test` hijau

## Comments

- **Ini keputusan yang paling mudah salah ditebak nanti**: `completed` menunggu URL, bukan
  sekadar status tayang. Kolom link Unggahan bersifat wajib, dan baris Unggahan tidak boleh
  dibuat tanpa itu. Mesin mengembalikan keduanya bersamaan untuk Threads, tetapi dokumentasi
  tidak menjanjikan hal yang sama untuk platform lain — jadi menunggu keduanya adalah
  pilihan yang aman, dan harus gagal bila logikanya salah.
- **Konsekuensi yang disengaja**: seluruh produk ikut, jadi caption di platform tujuan dapat
  menyebut produk yang tidak muncul di versi TikTok-nya. Itu manfaat dari kebebasan brand di
  platform tersebut, bukan bug.
- **Pencocokan username** hanya menentukan calon akun tujuan. Id Akun tetap disimpan
  eksplisit pada baris, karena dalam data uji dua Akun berusername sama persis lintas
  platform (`LivouGroup Default` di TikTok dan Shopee) — username tidak bisa membedakan
  keduanya, dan perubahan username belakangan tidak boleh mengubah riwayat.
- `renderCaption` dan `businessDateToday` sudah ada dan murni — pakai ulang, jangan tulis
  ulang. Tidak ada prefactor yang diperlukan sebelum tiket ini.
