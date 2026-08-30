# Jenis Content diturunkan dari media yang diunggah

Tanggal: 2026-08-30
Status: diterima
Menggantikan: poin 5 di [ADR-0007](0007-foto-jadi-aset-tunggal.md) (field jenis di dialog galeri)

## Konteks

ADR-0007 menetapkan tiga jenis Content (`single_photo`, `carousel`, `reel`) dan memindahkan
pemilihannya ke dialog "+ New Content": user memilih jenis lewat dropdown, lalu form menampilkan
field yang berbeda per jenis (satu foto / beberapa slide / satu video). Pilihan itu dikirim ke
server sebagai field form `jenis`.

Dropdown itu **redundan dan bisa salah**. Media yang diunggah sudah menentukan formatnya — tidak
ada keadaan di mana pilihan user berbeda dari isi unggahannya dan tetap benar. Yang terjadi
malah sebaliknya: user bisa memilih "Reel" lalu mengunggah foto, atau memilih "Carousel" untuk
satu foto, dan server akan menulis baris yang tidak sesuai isinya.

Keputusan user (2026-08-30): **hapus dropdown**. Jenis menjadi turunan murni dari media.

## Keputusan

### 1. Aturan turunan

Satu fungsi murni, `deriveJenis()` di `lib/photos.ts`, dipakai **klien dan server** sekaligus:

| Media yang diunggah | Jenis hasil |
|---|---|
| 1 foto | `single_photo` |
| 1 video | `reel` |
| >1 media (foto, video, atau campuran) | `carousel` |
| 0 media | tidak dapat ditentukan → form ditolak |

Satu implementasi bersama bukan sekadar penghematan: ID Content yang dipreview klien
(`NNN-S/C/R`) harus sama dengan baris yang ditulis server. Dua salinan pasti menyimpang.

### 2. Carousel boleh berisi video

Ini perubahan dari keadaan sebelumnya, di mana carousel hanya menampung foto. Sekarang slide
carousel boleh campur foto dan video — dua video, atau satu foto dengan dua video, semua sah.
Konsekuensinya:

- **Jenis slide tidak tersimpan di DB.** `content_slides` hanya menyimpan `filename`. Karena key
  storage dibuat oleh kita dengan ekstensi yang sesuai (`extensionFor` / `videoExtensionFor`) dan
  dua himpunan ekstensi itu tidak beririsan, jenis dibaca dari ekstensi lewat `mediaKindFor()` —
  pola yang sama dengan yang sudah dipakai `app/videos/[filename]` untuk menolak key non-video.
  Tidak ada migrasi, tidak ada backfill.
- **Video di-proxy lewat `/videos`, bukan `/photos`.** Rute itu yang mendukung Range request
  (agar `<video>` bisa seek) dan memvalidasi ekstensi. `mediaProxyUrl()` merutekan berdasar jenis.

### 3. Kontrak `POST /api/contents`

- Field `jenis` **tidak lagi dipakai untuk menentukan jenis** — server menurunkannya sendiri dari
  media yang masuk. Kalau klien mengirimnya, nilainya hanya diterima bila **cocok** dengan hasil
  turunan; kalau tidak, request ditolak 400. Ini membuat baris mustahil bertentangan dengan
  isinya, sekaligus membuat preview klien dan hasil server selalu sama.
- Antrean dikirim sebagai tiga field sejajar dalam **urutan antrean**: `mediaKinds` (jenis tiap
  slot), `contents` (file foto), `videoKeys` (key storage video yang sudah di-stage). Server
  men-zip ketiganya untuk membangun ulang urutan persis yang diatur user.
- **Satu request = satu Content.** Jalur batch lama (banyak foto + array `pics` paralel → banyak
  `single_photo`) dihapus, bersama field `pics`. PIC menjadi satu field `pic` per Content.
  Tidak ada pemanggil yang mengandalkan batch: UI selalu mengirim satu Content, dan
  `seed-demo.ts` mengunggah satu file per panggilan.
- Video diunggah client→bucket lewat presigned multipart **sebelum** POST; yang dikirim ke server
  hanya key-nya.

### 4. Agen menerima campuran apa adanya

Payload task (`photos[]` di `lib/api-tasks.ts`) dibangun dari cover + slide berurutan, jadi slide
video ikut terkirim ke agen seperti slide foto. Agen tidak diubah.

URL yang dikirim tetap memakai `photoPublicUrl()` (domain storage) — sama seperti foto, termasuk
masalahnya yang sudah ada: domain publik generik tidak terjangkau dari jaringan Indonesia
(temuan 2026-08-15). Ini tidak bertambah buruk dengan adanya slide video, dan memperbaikinya
terpisah dari keputusan ini.

## Konsekuensi

- **UI lebih sederhana.** Tiga pane preview bersyarat menjadi satu antrean; komponen
  `ReelPreviewCard` dan `JenisField` dihapus total (~180 baris).
- **Komposisi dialog akhirnya stabil.** Sebelumnya pane kiri diganti setiap jenis berubah, dan
  cabang carousel kehilangan `lg:pl-[10.25rem]` yang dipakai `new-product-dialog` — sehingga
  strip menggantung di luar kotak dialog. Satu pohon tanpa cabang memperbaiki keduanya.
- **Baris lama tidak tersentuh.** Ini perubahan kontrak input, bukan skema. Content yang sudah
  ada menyimpan jenisnya apa adanya; `PATCH /api/contents/[id]` tidak pernah mengubah jenis, jadi
  jenis tetap kekal setelah dibuat — sama seperti sebelumnya.
- **PIC kini wajib di server** untuk semua jenis (sebelumnya bisa kosong diam-diam di jalur
  `single_photo`). UI sudah mewajibkannya sejak ADR-0010, dan `/api/products` sudah menolak yang
  kosong.

## Alternatif yang dipertimbangkan

- **Biarkan dropdown, jadikan read-only.** Menjawab keluhan utama (jenis tidak bisa salah pilih),
  tapi menyisakan field yang tidak melakukan apa-apa dan tiga cabang pane di klien.
- **Simpan jenis slide di kolom DB baru.** Lebih eksplisit daripada membaca ekstensi, tapi butuh
  migrasi + backfill untuk data yang bisa diturunkan dari key yang sudah ada — nol manfaat.
- **Filter slide video dari payload agen.** Menghindari agen menerima video, tapi membuat isi
  komentar berbeda dari yang staff lihat di dashboard. Dipilih untuk tidak dilakukan.
