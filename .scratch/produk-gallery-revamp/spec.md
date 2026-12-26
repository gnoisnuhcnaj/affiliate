# Spec: Produk ↔ Gallery — registry terintegrasi, upload panel, dan cover kolase

Status: resolved (2026-12-24)

## Problem Statement

Saya (operator dashboard) kesulitan menjaga konsistensi data produk: saat upload foto ke Gallery saya harus mengetik ulang brand, nama produk, dan link affiliate secara manual — rawan salah ketik, duplikasi brand, dan link yang tidak konsisten antar foto. Link affiliate adalah inti bisnis ini (masuk ke komentar agent), jadi kesalahan link berarti kehilangan komisi. Selain itu: halaman Produk tidak bisa difilter, dan cover kartu Koleksi hanya menampilkan satu foto sehingga tidak mewakili isi album. Caption agent saat ini masih template mentah dengan placeholder `{link}`, padahal saya ingin agent tinggal copy caption yang sudah jadi berisi link.

## Solution

Foto Gallery dikaitkan secara nyata ke produk di registry Produk. Upload foto pindah ke panel samping (Sheet) dengan alur cascade: pilih brand → produk → link affiliate terisi otomatis dan tidak bisa diubah. Autocomplete dipakai konsisten di semua input brand/produk/PIC dengan saran saat mengetik dan opsi tambah baru saat tidak ada yang cocok. Halaman Produk mendapat filter pencarian + brand + PIC. Kartu Koleksi menampilkan cover kolase 9 foto. Payload agent mendapat caption yang sudah jadi (link tersubstitusi), dirender fresh setiap fetch — agent tinggal copy yang terbaru.

## User Stories

1. Sebagai operator, saya ingin mengetik di field brand dan melihat saran otomatis dari brand yang sudah ada, supaya saya tidak membuat penulisan brand yang duplikat.
2. Sebagai operator, saya ingin opsi "+ Baru…" muncul otomatis di saran saat yang saya ketik belum terdaftar, supaya saya bisa menambahkan brand/PIC baru tanpa keluar dari form.
3. Sebagai operator, saya ingin perilaku autocomplete yang sama untuk brand, produk, dan PIC di semua form, supaya pengalaman konsisten.
4. Sebagai operator, saya ingin filter di halaman Produk (pencarian teks, brand, PIC), supaya saya cepat menemukan produk tertentu saat registry membesar.
5. Sebagai operator, saya ingin membuka panel upload dari tombol di Gallery dan panel itu muncul penuh dari sisi kanan, supaya fokus saya ada pada satu alur upload.
6. Sebagai operator, saya ingin memilih brand dulu lalu memilih produk dari brand itu (cascade), supaya foto terkait ke produk yang benar.
7. Sebagai operator, saya ingin link affiliate Shopee dan TikTok muncul otomatis (read-only) setelah produk dipilih, supaya saya tidak pernah salah ketik link.
8. Sebagai operator, saya ingin memilih banyak file foto sekaligus dalam satu sesi upload yang semuanya terkait ke produk yang sama, supaya satu pemotretan produk bisa masuk sekaligus.
9. Sebagai operator, saya ingin tetap mengisi PIC di panel upload, supaya tercatat siapa yang mengunggah foto.
10. Sebagai operator, saya ingin upload diblokir dengan pesan jelas dan link ke halaman Produk bila produk belum terdaftar, supaya registry tidak pernah dilewati.
11. Sebagai operator, saya ingin melihat hanya brand yang sudah punya produk terdaftar di panel upload, supaya tidak ada jalan buntu (brand tanpa produk).
12. Sebagai operator, saya ingin mengedit foto lama dengan memilih produk dari cascade dan PIC, lalu link-nya otomatis mengikuti produk, supaya foto lama yang belum terkait bisa dirapikan.
13. Sebagai operator, saya ingin kartu Koleksi menampilkan kolase 9 foto sesuai urutan album, supaya saya bisa menilai isi album sekilas.
14. Sebagai operator, saya ingin foto ke-9 tampak blur dengan overlay "+N" bila album berisi lebih dari 9 foto, supaya saya tahu ada lebih banyak foto di dalamnya.
15. Sebagai operator, saya ingin album dengan kurang dari 9 foto menampilkan sel kosong yang terlihat, supaya jumlah foto album terbaca jujur.
16. Sebagai operator, saya ingin album kosong menampilkan placeholder, supaya kartu tidak terlihat rusak.
17. Sebagai Hermes agent, saya ingin menerima caption yang sudah jadi dengan link affiliate tersubstitusi di payload task, supaya saya tinggal copy caption itu tanpa merangkai sendiri.
18. Sebagai Hermes agent, saya ingin caption selalu dirender fresh saat fetch, supaya saya selalu memakai template dan link terbaru.
19. Sebagai operator, saya ingin semua foto dummy seed menyesuaikan model data baru (terkait produk, punya link baru), supaya demo tetap merepresentasikan sistem sesungguhnya.
20. Sebagai operator, saya ingin perubahan schema ini aman untuk produksi yang belum ter-deploy, supaya migration berikutnya tidak menabrak.

## Implementation Decisions

- **Migration aditif `0003`** pada tabel photos: kolom `product_id` (text, nullable, FK ke products.id) dan dua kolom link baru `shopee_link` / `tiktok_link` (text, nullable). Kolom lama `affiliate_link` tetap ada.
- **Fallback link**: jalur pembaca link (payload agent) memakai `shopee_link ?? affiliate_link` — tidak ada backfill, tidak ada drop; foto lama tetap berfungsi.
- **Kaitan foto ↔ produk** menyimpan salinan link produk ke dua kolom baru saat foto dibuat/dikaitkan (snapshot); mengaitkan foto ke produk yang berbeda memperbarui salinan link-nya.
- **Komponen autocomplete baru (combobox)** dibangun dari komponen shadcn native (command + popover — perlu ditambahkan ke project); perilaku: ketik menyaring saran, opsi "+ Baru…" muncul otomatis saat tak ada yang cocok, nilai baru dikirim sebagai teks. Komponen ini satu-satunya dan dipakai ulang untuk brand, produk, dan PIC di dialog Produk, panel upload Gallery, dan dialog edit foto.
- **Panel upload Gallery** memakai komponen Sheet yang sudah ada: konten dari kanan, lebar penuh di mobile; urutan isi: Brand (combobox, hanya brand yang punya produk terdaftar, tanpa "+ Baru…", dengan petunjuk ke halaman Produk) → Produk (combobox cascade dari brand) → preview link Shopee & TikTok read-only → PIC (combobox dengan "+ Baru…") → area multi-file dengan thumbnail preview + tombol hapus per file → tombol Upload yang aktif hanya bila brand + produk + PIC + minimal satu file terpenuhi. Upload per sesi: satu produk untuk semua file di sesi itu.
- **Uploader inline lama dihapus total**; tombol "+ Upload Foto" di header Gallery membuka panel.
- **Blokir tanpa produk terdaftar**: jika brand terpilih tidak punya produk, tampilkan pesan jelas dengan link navigasi ke halaman Produk; upload tidak dapat dilanjutkan.
- **Dialog edit foto** berubah menjadi: pilih produk (combobox cascade brand → produk) + PIC; link read-only mengikuti produk. Foto tanpa kaitan dapat dikaitkan dari sini.
- **Filter halaman Produk**: pencarian teks (nama produk) + dropdown brand + dropdown PIC; pola filter Gallery yang sudah ada dipakai sebagai preseden.
- **Cover kolase kartu Koleksi**: grid 9 sel, urutan sesuai posisi album; bila foto > 9, sel ke-9 menampilkan foto ke-9 dengan blur + overlay "+N" (N = sisa foto); bila < 9, sel terisi apa adanya dan sisanya sel kosong terlihat; bila 0 foto, placeholder ikon. Hanya di kartu daftar Koleksi — halaman detail tetap grid penuh.
- **Payload agent**: field baru `caption` berisi captionTemplate koleksi dengan placeholder `{link}` tersubstitusi oleh link Shopee foto pertama (shopee_link ?? affiliate_link); `captionTemplate` tetap dikirim untuk kompatibilitas; rendering terjadi saat fetch (selalu terbaru). Dokumentasi agent di-update sesuai kontrak baru.
- **API route dashboard tetap inline** (tanpa lib/ terpisah), konsisten konvensi repo; endpoint upload foto menerima `productId` dan menyimpan kedua link sebagai snapshot; endpoint edit foto menerima `productId` dan memperbarui kaitan + link.
- **Seed demo** (`scripts/seed-demo.ts`) diperluas: produk dummy yang sudah ada dipakai untuk mengaitkan foto-foto dummy, sehingga semua halaman (termasuk Produk & kolase) menampilkan data yang konsisten dengan model baru.

## Testing Decisions

- **Prinsip**: hanya perilaku eksternal yang dites (bentuk data, state database, isi payload), bukan detail implementasi internal.
- **Seam 1 — model data**: tes di lapisan skema dengan PGlite in-memory + migration asli. Cakupan: kolom baru ada dan nullable; mengaitkan foto ke produk menyalin kedua link; mengaitkan ulang memperbarui salinan; FK membatasi produk yang tidak ada. Preseden: `tests/schema.test.ts` (blok `products registry` adalah contoh terdekat).
- **Seam 2 — payload agent**: tes fungsi payload di lapisan lib. Cakupan: `caption` tersubstitusi link Shopee; fallback ke `affiliate_link` bila `shopee_link` kosong; `captionTemplate` tetap ada; foto tanpa produk tidak merusak payload. Preseden: `tests/api-tasks.test.ts` (assert bentuk payload sudah ada).
- **UI tanpa test otomatis** (repo tidak punya infrastruktur UI test): combobox, panel Sheet, kolase, dan filter diverifikasi dengan checklist manual di dev server (urutan cascade, blok tanpa produk, blur "+N", sel kosong, filter, edit foto lama) plus lint dan build.
- **TDD dipakai selama implementasi** untuk kedua seam di atas (red-green-refactor per perilaku).

## Out of Scope

- Edit/hapus/filter produk di halaman Produk (scope sebelumnya: daftar + register + filter saja).
- Integrasi koleksi yang memilih produk (bukan foto) — koleksi tetap berisi foto; kaitan produk hanya di sisi foto.
- Multi-link dalam caption agent — caption memakai Shopee saja; TikTok tersimpan dan tampil tapi tidak masuk caption.
- Penghapusan kolom `affiliate_link` lama (fallback dipertahankan).
- Custom domain storage / penyelesaian blok r2.dev (tercatat di CLAUDE.md, pekerjaan terpisah).
- Seed/verifikasi produksi (tertahan menunggu env openship — pekerjaan terpisah).
- Edit/hapus produk, import massal produk, dan manajemen PIC sebagai entitas terpisah.

## Further Notes

- Semua komponen UI wajib shadcn/ui native; penambahan command & popover dilakukan via CLI shadcn resmi. UI copy Bahasa Indonesia, kode & komentar Inggris.
- Konvensi database: `const db = await getDb()`, baris tunggal via `(await db.select()...)[0]`, timestamp text ISO.
- Perubahan payload agent memerlukan update `docs/hermes-agent-brief.md` (kontrak caption) — Hermes belum dipasang, jadi tidak ada risiko backward-compat eksternal.
- Produksi belum menjalankan migration 0002 (tabel products) maupun kode terbaru; migration 0003 ini additive sehingga aman berapapun urutan apply saat deploy.
- PGlite lokal rentan corrupt bila dev server dimatikan kasar — matikan graceful, dan `pnpm seed:demo` dapat meregenerasi seluruh dummy kapan saja.

## Comments

- 2026-12-24: semua tiket (01–07) selesai. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
