# Judul Quick Report menyebut platform ("Quick Report - TikTok")

Tanggal: 2026-09-04
Status: diterima
Menggantikan: sebagian [ADR-0019](0019-quick-report-hanya-tiktok.md) (2026-09-03, hanya keputusan judul panel)

## Konteks

ADR-0019 mengunci Quick Report ke satu platform, `tiktok`, dan — pada baris keputusan
terakhirnya — memilih judul panel tetap **"Quick Report"** dengan alasan netral: tidak perlu
diubah lagi kalau kelak platformnya bertambah.

Panel saat itu tetap memberi tahu platformnya, tetapi hanya **di dalam** form: field
`Platform` berisi label statis "TikTok" plus keterangan "Platform lain lewat Auto Schedule."
Artinya operator baru tahu ini form TikTok **setelah** membukanya.

Di dua entry point, informasi itu datang terlambat:

- **List view** — item menu di kolom Aksi berbunyi "Quick Report". Operator memilihnya tanpa
  tahu platform mana yang akan dicatat, padahal menu itu berdampingan dengan "Edit" dan
  "Auto Schedule" yang jelas maksudnya.
- **Preview morph** — tombol di kolom kanan foto juga berbunyi "Quick Report", dan tombol
  inilah yang dilihat orang saat sedang menatap Content, sebelum form muncul.

Karena form ini kini permanen satu platform (bukan sekadar default yang bisa dipilih ulang),
nama platform bukan lagi detail yang bisa berubah sewaktu-waktu — ia bagian dari identitas
tombolnya.

## Keputusan

Cantumkan platform pada judul: **"Quick Report - TikTok"**, di tiga permukaan yang terlihat
user:

- tombol di kolom aksi preview (CarouselBody),
- item menu di list view,
- judul panel form.

Kapitalisasi mengikuti `PLATFORM_LABELS.tiktok` di `components/new-unggahan-dialog.tsx`, yaitu
**"TikTok"**, bukan "Tiktok".

Teks error di dalam form tidak memakai judul baru. Kalimatnya diubah dari "Quick Report hanya
untuk TikTok" menjadi **"form ini hanya untuk TikTok"** — menyisipkan judul baru di sana akan
menghasilkan "Quick Report - TikTok hanya untuk TikTok", yang mengulang kata yang sama dua
kali dalam satu kalimat. Kalimat itu menjelaskan ATURAN validasi (URL harus TikTok), bukan
nama tombolnya, jadi ia tidak perlu memuat judulnya.

## Yang sengaja TIDAK diubah

Nama kode tidak di-rename — prop `showReportActions`, state `quickReport`, nama file
`quick-report-popover.tsx`, `lib/quick-report.ts`, dan nama test tetap "quick report".
Alasannya sama dengan yang ADR-0019 (baris "Yang sengaja TIDAK diubah") pakai untuk
`lib/quick-report.ts`: itu pengenal internal, bukan kebijakan UI. Menggantinya akan
memperbesar diff dan membatalkan test tanpa mengubah apa pun yang dilihat user.

`lib/quick-report.ts` tetap memvalidasi daftar platform penuh, seperti yang ADR-0019 putuskan.

Field `Platform` di dalam form tetap ada: menamai platform di judul tidak menggantikan
kebutuhan melihatnya saat mengisi form.

## Konsekuensi

- Kalau kelak Quick Report dibuka untuk platform kedua, judulnya harus diubah — itu beban
  pemeliharaan yang secara sadar diterima, berlawanan dengan pilihan ADR-0019. Titik
  perubahannya tunggal per permukaan, bukan tersebar.
- Tombol di dua entry point kini lebih panjang. Kolom aksi preview lebarnya di-clamp
  (`w-[min(384px,...)]`) dan tombolnya `h-auto` dengan padding sendiri, sehingga teks lebih
  panjang tidak memotong tata letak — diverifikasi lewat QC browser.

## Temuan saat QC: popover list view tidak pernah terbuka

QC label baru menemukan bahwa entry point list view sudah rusak **sebelum** rename ini —
popover muncul lalu lenyap dalam ~1 detik. Dua penyebab, keduanya diperbaiki pada perubahan
yang sama:

1. **Popover tertutup oleh serahan fokus.** Popover Radix di sini non-modal, dan
   `PopoverContentNonModal` hanya memaafkan dismissal fokus bila didahului `pointerdown` di
   luar. Dibuka dari item DropdownMenu, tidak ada `pointerdown` semacam itu: menu unmount,
   mengembalikan fokus ke trigger-nya, dan Radix membaca `focusin` itu sebagai interaksi luar.
   Perbaikan: `keepOpenDuringFocusHandoff` di `lib/dismiss-guard.ts`, dipakai hanya pada saat
   terbuka — klik luar, Escape, Tab, dan tombol "Tutup panel" tetap menutupnya (semuanya
   diverifikasi). Jendela waktu dihitung dari **gestur klik**, bukan dari mount: hop terakhir
   serahan fokus mendarat ~3,9 detik setelah klik, jadi jendela berbasis mount (1 detik) selalu
   meleset.

2. **Panel terpotong di atas viewport.** Anchor-nya adalah span `fixed -top-40` (off-screen),
   dan deteksi tabrakan Radix mengukur ruang di sekitar anchor — dari anchor di luar layar ia
   melaporkan 804px ruang tersedia untuk panel 640px, lalu menempatkannya di `y=-156` dengan
   judul dan tombol tutup di luar jangkauan. Perbaikan: anchor diganti ke kotak nyata di dalam
   viewport (`fixed right-4 top-4`), plus `avoidCollisions` dan `collisionPadding`. Keduanya
   diperlukan — hanya `avoidCollisions` tidak mengubah apa-apa selama anchor-nya off-screen.

Bug nomor 2 tersembunyi oleh bug nomor 1: panel mati pada tinggi 92px sebelum sempat mencapai
tinggi penuh 640px, jadi posisinya yang salah tidak pernah terlihat. Setelah nomor 1
diperbaiki, nomor 2 menjadi kelihatan.

Tinggi panel tetap `h-[min(80vh,640px)]`, bukan `max-h`: `QuickReportPanel` memakai `h-full`
dengan `ScrollArea` di dalamnya, sehingga ia butuh kotak dengan tinggi pasti sebagai acuan
gulir. `max-h` akan menyusutkannya ke tinggi konten dan form tumbuh melewati viewport alih-alih
menggulir.
