# Link produk di-resolve LIVE, dan link affiliate dimiliki Akun Affiliate

Tanggal: 2026-08-23
Status: diterima — **menggantikan** keputusan snapshot pada [ADR-0001](0001-foto-snapshot-produk.md) (bagian link; identitas produk tetap snapshot)

## Konteks

Sejak awal, `products.shopeeLink` adalah link affiliate (glossary lama: "link affiliate kanonik"). Dua masalah muncul saat operasi:

1. Link affiliate bisa **mati kapan saja** (kadaluarsa program, akun diblokir). Tanpa URL katalog murni di registry, tidak ada fallback dan tim harus buru-buru mencari link.
2. Tidak ada jawaban atas pertanyaan "komisi komentar ini cair ke akun siapa?" — link affiliate tidak terikat pemilik.

## Keputusan

> **Penamaan di layar (2026-09-02):** istilah di bawah ini adalah konsep domain.
> Yang dibaca pengguna memakai awalan `Affiliate - ` — `Affiliate - Link Shopee`,
> `Affiliate - Akun Shopee`, dst. — diatur tersendiri di
> [ADR-0017](0017-penamaan-kolom-affiliate.md). Badan keputusan ini sengaja tidak diubah.

1. **Dua jenis link per platform di produk**: *Link Produk Langsung* (URL katalog tanpa tracking; Shopee wajib, TikTok opsional) dan maksimal **satu Link Affiliate aktif per platform**, masing-masing dimiliki satu **Akun Affiliate** (registrasi satu orang pada satu program — Shopee ATAU TikTok, satu baris per program). Mengganti link = menimpa (tanpa riwayat); riwayat komisi dilacak di dashboard program afiliasinya, bukan di sini.
2. **Resolusi LIVE menggantikan snapshot link.** Saat task diambil agent, link foto di-resolve dari kondisi produk terbaru: Link Affiliate platform itu → kalau tidak ada, Link Produk Langsung. Foto lama otomatis ikut link baru tanpa relink manual. Identitas produk (nama/brand) tetap snapshot di foto (tidak berubah mengikuti produk).
3. **Payload agent**: `photos[].affiliateLink` = link efektif hasil resolusi live (tetap satu link per foto); ditambah field link TikTok efektif untuk komentar dua-platform. `{link}` di caption tetap substitusi link efektif foto pertama.
4. **Migrasi**: link affiliate existing dipindahkan ke struktur baru di bawah Akun Affiliate placeholder "LivouGroup Default"; kolom Link Produk Langsung mulai kosong dan diisi manual oleh PIC.

## Konsekuensi

- Riwayat audit antar-foto melemah: foto yang sama bisa terposting dengan link beda di waktu beda. Diterima karena `postings.captionUsed` + `targetSnapshot` tetap merekam apa yang benar-benar terposting, dan kebutuhan operasional (fallback anti link mati, atribusi komisi, zero-touch relink) lebih penting.
- ADR-0001 tetap berlaku untuk aspek non-link (identitas produk snapshot, hapus album tidak menghapus foto).

## Alternatif yang ditolak

- **Tetap snapshot + relink manual** (ADR-0001 apa adanya): aman untuk audit tapi setiap ganti link mati harus relink semua foto produk terkait — beban operasional berulang.
- **Matriks banyak link per (produk × akun)** dengan rotasi/pemilihan akun: kapasitas datanya tidak dibutuhkan — hanya satu link aktif per platform yang realistis dirawat tim.
