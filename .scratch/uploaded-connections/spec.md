# Spec: Koneksi /uploaded ke Halaman Lain (uploaded-connections)

Status: resolved (2026-12-24)

Sumber: grilling session 2026-08-26 (design tree terkunci & dikonfirmasi). Glossary sudah diupdate: entitas library kanon **Content** (bukan "foto"), dan aturan brand TikTok masuk definisi **Unggahan**.

## Problem Statement

Tabel Unggahan di `/uploaded` adalah jalan buntu: nama Content cuma teks (tidak bisa lihat preview medianya), tidak ada informasi produk apa yang dipasarkan, dan kolom "PIC" sebenarnya cuma badge Agent/Staff — bukan orang. Mengisi caption manual melelahkan karena link affiliate Shopee/TikTok harus dicopy-paste per produk, dan tidak ada cara tahu siapa yang mengunggah karena login belum punya identitas.

## Solution

Jadikan `/uploaded` pusat navigasi: baris unggahan bisa dibuka preview Content-nya di `/content`, tiap unggahan mencatat daftar produk (multi-select combobox group-by-brand, dengan aturan satu-brand khusus TikTok), PIC menjadi orang sungguhan yang otomatis terisi dari identitas login (identitas ringan: pilih nama anggota tim setelah password), dan caption bisa di-generate otomatis lengkap dengan link Shopee/TikTok efektif tiap produk terpilih — tetap editable setelah generate.

## User Stories

1. Sebagai staff, saya ingin klik nama Content di baris `/uploaded` sehingga halaman `/content` terbuka langsung dengan modal preview item itu (gambar / strip carousel / video reel).
2. Sebagai staff, saya ingin kolom **Product** di tabel `/uploaded` sehingga kelihatan produk apa saja yang dipasarkan tiap unggahan.
3. Sebagai staff, saya ingin memilih lebih dari satu produk di dialog unggahan (multi-select) sehingga satu unggahan yang mewakili banyak produk tercatat lengkap.
4. Sebagai staff, saya ingin daftar produk di combobox dikelompokkan per brand sehingga cepat menemukan produk yang dicari.
5. Sebagai staff yang mengunggah ke TikTok, saya ingin produk dari brand lain menjadi tidak bisa dipilih setelah produk pertama dipilih sehingga saya tidak pelanggaran aturan satu-brand-per-unggahan-TikTok.
6. Sebagai staff yang mengunggah ke platform selain TikTok (Shopee/IG/FB/Threads), saya ingin bebas mencampur brand dalam satu unggahan.
7. Sebagai staff, saya ingin validasi "minimal 1 produk" dengan pesan error yang jelas di field sehingga unggahan tanpa produk tidak tersimpan tanpa sengaja.
8. Sebagai staff, saya ingin tombol **Generate** di field caption sehingga caption berisi nama produk + link Shopee & TikTok tiap produk terpilih terbuat dalam sekali klik.
9. Sebagai staff, saya ingin hasil caption generate tetap bisa diedit manual sehingga saya bisa menyesuaikan gaya bahasa.
10. Sebagai staff, saya ingin link diambil LIVE dari kondisi produk terbaru (Link Affiliate aktif, fallback Link Produk Langsung) sehingga caption tidak berisi link basi.
11. Sebagai staff, kalau ada produk tanpa link di suatu platform, saya ingin link itu di-skip dan muncul warning sehingga saya tahu caption-nya kurang lengkap.
12. Sebagai anggota tim, setelah memasukkan password dashboard saya ingin diminta memilih identitas saya (daftar anggota tim aktif: staff/agent) sehingga aktivitas saya teratribusikan benar.
13. Sebagai anggota tim, saya ingin identitas saya tersimpan sehingga tidak ditanya ulang setiap membuka halaman.
14. Sebagai anggota tim, saya ingin bisa berganti identitas kapan saja lewat menu user di header.
15. Sebagai anggota tim, saya ingin dialog unggahan otomatis mengisi PIC dengan identitas saya sehingga tidak perlu pilih manual tiap kali.
16. Sebagai staff, saya ingin tetap bisa mengganti PIC secara manual ke anggota tim aktif lain sehingga kasus "yang upload bukan yang pegang akun" tetap tercakup.
17. Sebagai penonton tabel, saya ingin kolom PIC menampilkan nama orang; baris lama yang belum punya PIC tetap tampil badge Agent/Staff seperti sekarang.
18. Sebagai admin, saya ingin relasi unggahan↔produk tersimpan sebagai data (bukan teks tempelan) sehingga bisa dianalisis/di-query kemudian.
19. Sebagai staff, saya ingin mengedit unggahan dan mengubah daftar produknya sehingga salah pilih masih bisa dikoreksi.
20. Sebagai staff, saya ingin baris lama tanpa produk tampil "—" di kolom Product tanpa error sehingga tabel tetap konsisten.
21. Sebagai developer/staff QA, saya ingin seed demo menyertakan contoh unggahan multi-produk sehingga perilaku baru bisa diuji visual.
22. Sebagai agent (identitas bertipe agent) yang menginput unggahan, saya ingin PIC otomatis terisi nama saya sehingga atribusi jalur agent juga akurat.

## Implementation Decisions

- **Relasi unggahan↔produk**: join table many-to-many baru (unggahanId, productId). Hapus unggahan ikut menghapus relasinya (cascade dari sisi unggahan); hapus produk yang masih direferensikan ditolak (restrict), konsisten dengan referensi lain di skema. Migration aditif.
- **Validasi**: `validateUnggahan` diperluas — daftar produk wajib ≥1 (create dan PATCH merged-result). Pesan error Bahasa Indonesia.
- **List API**: `listUnggahans` mengembalikan nama produk (array) + nama PIC (join team members) per baris untuk tabel.
- **Brand-lock**: logika murni di lapisan lib — hanya aktif ketika platform `tiktok`: produk pertama yang dipilih menentukan brand, sisanya difilter/disable. Platform lain tanpa batasan. Dieksekusi di sisi client (combobox), fungsi murni agar mudah dites.
- **Combobox produk**: shadcn Command dalam Popover, dikelompokkan per brand (CommandGroup per brand); item brand lain `disabled` saat brand-lock aktif. Pola form mengikuti konvensi repo (tombol submit tidak pernah disabled karena validasi; flag `attempted` + FieldError).
- **Caption generator**: fungsi murni, template hardcoded minimal — header brand + bullet per produk `Nama — Shopee {link} | TikTok {link}` (link yang tidak ada di-skip). Input: daftar produk terpilih beserta link efektifnya dari `effectiveProductLinks` (existing — Link Affiliate aktif ?? Link Produk Langsung). Hasil mengisi textarea Caption dan tetap editable. Warning toast bila ada link yang hilang.
- **Identitas ringan**: setelah password dashboard benar, langkah kedua memilih anggota tim **aktif** (staff/agent); tersimpan di cookie sesi terpisah berisi id anggota; divalidasi server-side (anggota harus ada & aktif). Ganti identitas lewat menu user header (stub NavUser yang sudah ada diaktifkan fungsinya). Tanpa permission per-orang — semua API tetap satu password.
- **PIC**: kolom nullable baru di unggahan merujuk anggota tim. Default di dialog = identitas dari cookie; bisa dioverride via Select anggota aktif. Baris lama (null) tetap tampil badge Agent/Staff dari `handledBy` Akun Sosmed.
- **Navigasi kolom Content**: anchor `/content?item={id}`; halaman `/content` membaca query param tersebut dan auto-membuka modal preview item (modal carousel/reel/single sudah ada — tinggal dipicu).
- **Kolom Product di tabel**: teks daftar nama produk; tanpa link (keputusan tujuan klik ditunda).
- **Deep-link Account**: DITUNDA sampai sesi pengembangan `/accounts` selesai — konfirmasi ulang ke user di akhir iterasi ini.
- **Seed demo**: diperluas dengan contoh unggahan multi-produk (termasuk kasus TikTok satu-brand).

## Testing Decisions

- Hanya perilaku eksternal yang dites, bukan detail implementasi.
- **Seam utama: lapisan lib terhadap test-DB** — prior art `tests/unggahan.test.ts` (create/update/list + validasi + cascade), `tests/social-accounts.test.ts`. Diperluas untuk: validasi ≥1 produk, persistensi join table (create/edit/delete), enrichment nama produk & PIC di list, dan penolakan hapus produk yang masih direferensikan.
- **Fungsi murni dites langsung**: brand-lock (platform tiktok vs lainnya, urutan pilihan, disable) dan caption generator (multi-produk, link parsial/skip, output deterministik) — prior art `tests/format.test.ts`, `tests/product-links.test.ts`.
- **Identitas**: test tingkat route/helper mengikuti prior art `tests/api-auth.test.ts` — cookie anggota valid/aktif/invalid.
- Tidak membuat seam UI baru; QC visual tetap lewat browser QC manual sesuai aturan proyek (task space `Affiliate-QC`, DOM assertions, tutup semua tab).

## Out of Scope

- Deep-link kolom Account ke `/accounts` (menunggu sesi lain; konfirmasi ulang nanti).
- Permission/hak akses per anggota tim (auth tetap satu password dashboard).
- Multi-produk pada level Content/galeri (skema foto tidak disentuh).
- Penugasan agent permanen pada Akun Sosmed (field assignment akun).
- Finalisasi format caption (hashtag/kampanye) — template minimal dulu, mudah diganti.
- Backfill produk untuk baris unggahan lama.

## Further Notes

- Migration baru berarti dev server harus direstart (auto-migrate memoized per proses).
- Ada pekerjaan menggantung terpisah: fitur caption/musik (commit 128220f) menunggu restart dev server untuk backfill + QC.
- Istilah: pakai **Content**, **Unggahan**, **Produk**, **Akun Sosmed**, **Link Efektif** sesuai CONTEXT.md; hindari "foto", "post", "materi".

## Comments

- 2026-12-24: tiket 01–05 selesai, satu digantikan ADR-0010. Catatan QC browser per tiket tetap berlaku. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
