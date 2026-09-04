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
