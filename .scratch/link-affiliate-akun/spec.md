# Spec: Link Produk Langsung + Akun Affiliate + Resolusi Link Live

Tanggal: 2026-08-23
Sumber: sesi grill-with-docs (keputusan Q1–Q16). Keputusan arsitektur: ADR-0003 (menggantikan bagian link ADR-0001).

## Masalah

1. `products.shopeeLink`/`tiktokLink` hari ini adalah **link affiliate** (glossary lama). Tidak ada URL katalog murni — saat link affiliate mati, tidak ada fallback.
2. Tidak ada atribusi "komisi cair ke akun siapa" — link affiliate tidak terikat pemiliknya.
3. Foto menyimpan snapshot link (ADR-0001 lama) — tiap ganti link, semua foto terkait harus di-relink manual.
4. Halaman `/accounts` hanya mengelola Akun Threads; tidak ada tempat mendaftarkan Akun Affiliate.
5. Tombol Edit & Hapus di product detail sheet masih placeholder.

## Model domain baru

- **Link Produk Langsung** (`products.shopeeLink`, `products.tiktokLink` — repurposed): URL katalog tanpa tracking. Shopee wajib saat register, TikTok opsional.
- **Akun Affiliate** (tabel baru `affiliate_accounts`): registrasi satu orang pada satu program afiliasi — `platform: 'shopee' | 'tiktok'` (**satu baris per program**, satu orang dengan keduanya = 2 baris). Field: `id`, `name` (label bebas, mis. "Rina"), `platform`, `status: 'active'|'paused'`, `notes?`, `createdAt`. Tidak ada kredensial/login.
- **Link Affiliate** (tabel baru `product_affiliate_links`): `(productId, platform)` **unique** — maksimal 1 aktif per platform per produk. Field: `id`, `productId` → products (cascade), `affiliateAccountId` → affiliate_accounts (cascade), `platform`, `link`, `createdAt`. Mengganti link = timpa nilai `link` pada baris yang sama (tanpa riwayat).
- **Resolusi LIVE** (menggantikan snapshot link): saat task diambil agent, link efektif foto = kondisi produk terbaru via join `photos.productId → products → product_affiliate_links`. Prioritas per platform: Link Affiliate platform itu → kalau kosong, Link Produk Langsung platform itu. Foto standalone: legacy `photos.affiliateLink`. Identitas produk (nama/brand) tetap snapshot di foto (tidak berubah).
- **Payload agent**: `photos[].affiliateLink` = link efektif Shopee-priority hasil resolusi live (bentuk lama tetap); TAMBAH field baru `tiktokAffiliateLink` per foto (link efektif TikTok, nullable). `{link}` caption tetap dari foto pertama (Shopee-priority). ⚠️ Update wajib: `docs/openapi.json` + tabel tools `docs/hermes-agent-brief.md`.

## Migrasi data

- Buat Akun Affiliate placeholder "**LivouGroup Default**" (platform `shopee`) + baris `tiktok`.
- Semua `products.shopeeLink`/`tiktokLink` existing (yang semula link affiliate) pindah ke `product_affiliate_links` di bawah akun placeholder.
- Kolom link produk langsung mulai **kosong**; PIC isi manual pelan-pelan. Validasi register produk berubah: Shopee langsung wajib, afiliasi tidak lagi syarat register.

## Perubahan UI

### Route rename (Q7)
- `/gallery` → `/content`; `/products` → `/brand-product`. Label nav memang sudah "Content"/"Brand Product". Yang disentuh: page routes + semua `<Link href>`/`router.push` (~8 file UI). `/api/*`, `/photos/[filename]` TIDAK disentuh. `docs/openapi.json` aman (hanya API agent).

### Halaman /accounts jadi dua tab (Q6, Q8)
- Tab **Akun Threads** (existing, apa adanya) + tab **Akun Affiliate** (baru): daftar kartu/baris `[nama] [platform badge] [status]`, dialog tambah (nama, platform select, catatan opsional), aksi pause/activate & hapus (AlertDialog konfirmasi yang menyebut jumlah link afiliasi produk yang ikut terhapus — cascade).

### Brand Product sheet (Q12, Q14, Q15)
- Section baru **Link Affiliate**: per platform tampilkan link aktif + nama Akun Affiliate pemiliknya, tombol ganti (input link baru + pilih akun dari daftar), tombol hapus. Menimpa link lama di baris yang sama (unique per platform).
- **Edit Produk** hidup: nama, brand, PIC, link produk langsung Shopee/TikTok (tanpa ganti foto). **Hapus Produk** hidup dengan AlertDialog (foto objek storage ikut terhapus; foto gallery tidak ikut terhapus).
- Form register produk (`new-product-dialog.tsx`): field "Link affiliate Shopee" diganti "Link produk Shopee" (wajib) + "Link produk TikTok" (opsional); link afiliasi diisi belakangan di sheet.

## Aturan main (Q15–Q16)

1. Satu Akun Affiliate max 1 link per produk per platform (enforced unique index).
2. Hapus Akun Affiliate → link-linknya di semua produk ikut terhapus (cascade), konfirmasi menyebut jumlahnya. Status paused informatif saja — resolusi tidak melihat status.
3. Karena max 1 per platform, "pemilihan" link tidak ada cabang: affiliate ada → pakai; tidak ada → link langsung. Kalau keduanya kosong untuk platform itu → foto tanpa link platform itu (Shopee fallback terakhir: legacy `photos.affiliateLink` bila ada).

## Out of scope

- Ganti foto produk di Edit.
- Riwayat/perbandingan link affiliate lama.
- Auto-generate link afiliasi dari dashboard Shopee/TikTok.
- Mapping Akun Threads ↔ Akun Affiliate.
