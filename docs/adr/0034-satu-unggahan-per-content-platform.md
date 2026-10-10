# Satu Content × satu platform = satu Unggahan

Tanggal: 2026-09-30
Status: diterima
Menggantikan: aturan "reposting allowed, no dedupe" pada `db/schema.ts` (unggahans)

## Konteks

`unggahans` sejak awal ditulis **tanpa** batasan unik: satu Content boleh punya
beberapa baris di platform yang sama, dengan Akun atau link yang berbeda.
Schema dan tes saat itu menegaskan ini secara eksplisit —
`tests/unggahan.test.ts` punya kasus bernama *"allows reposting the same item
to the same platform (no dedupe)"*.

Aturan itu menimbulkan dua masalah yang baru terasa saat keranjang TikTok masuk
(2026-09-29):

- **Data demo menumpuk.** Di `/uploaded`, content 010-S muncul dua kali di
  TikTok — 21 Sep dengan link video asli, lalu 25 Sep dengan link dummy. Kedua
  baris sama-sama sah, dan tidak ada yang bisa bilang mana yang sebenarnya.
- **Satu publikasi terbelah.** Metrik, cart, dan form edit terpecah ke dua baris
  untuk satu unggahan yang sama. Setiap kali keranjang ditandai di satu
  baris, baris yang lain menampilkan fakta yang bertentangan.

Yang menentukan: **pasangan Content × platform itulah yang mengidentifikasi
satu publikasi.** Akun dan link bukan identitas — Akun bisa diganti, link bisa
salah ketik dan dikoreksi. Jadi untuk publikasi yang sama, pasangan itu harus
kembar.

## Keputusan

**Satu Content × satu platform = satu Unggahan.** Baris kedua untuk pasangan
yang sama ditolak.

- **Penolakan ada di dalam `createUnggahan`**, bukan di setiap route. Ada lima
  pemanggilnya: dua route unggahan, `recordManualStage`, jalur reconcile mesin,
  dan pembuatan Content. Aturan yang disimpan per-pemanggil adalah aturan yang
  satu refactor lagi akan hilang di lima tempat dari lima.
- **Tipe error sendiri**, `UnggahanDuplicateError`, supaya route bisa
  membedakannya dari kegagalan biasa dan mengembalikan **400** dengan
  alasannya — bukan "gagal menyimpan" yang tidak membantu.
- **`PATCH` juga dijaga.** Memindahkan baris ke platform yang sudah dipakai
  Content itu akan menghasilkan pasangan kembar persis seperti yang create
  menolak. Ceknya hanya jalan bila platform benar-benar berubah, dan
  mengecualikan baris itu sendiri agar simpan tanpa perubahan tidak tersandung.
- **Koreksi bukan baris baru.** Salah ketik link diperbaiki dengan mengedit baris
  yang sudah ada (`updateUnggahan`). Unggahan kedua berarti"baris kedua
  merepresentasikan hal yang sama", bukan sejarah.
- **Repost adalah Content BARU.** Kalau Asset yang sama ditayangkan ulang,
  ia dicatat sebagai Content terpisah — persis seperti model Task yang sudah
  dipakai (ADR-0012, satu task = satu content).

## Konsekuensi

- Baris yang sudah terlanjur kembar **tidak dihapus otomatis.** Aturan ini
  hanya berlaku untuk penulisan baru; menghapusnya adalah keputusan data
  yang harus diambil manusia, bukan efek samping ADR.
- `POST /api/unggahan` dan `backfillTiktokPublication` sekarang memakai
  pemeriksaan yang sama, jadi keduanya tidak bisa berbeda pendapat soal apa
  yang disebut duplikat.
- Tes `tests/unggahan.test.ts` yang tadinya mengunci aturan sebaliknya
  **diubah** menjadi mengunci penolakan. Keduanya tidak bisa benar; yang
  berlaku adalah yang terakhir.

## Alternatif yang ditolak

- **Unique index di database.** Lebih tegas, tapi tidak bisa dibatalkan dengan
  pesan yang bisa dibaca staf, dan baris kembar yang sudah terlanjur ada akan
  membuat migrasi gagal — jadi tetap perlu pembersihan manual yang sama.
- **Menyembunyikan duplikat lewat form.** Menyembunyikan masalah, bukan menyelesaikannya.
- **Membolehkan repost dengan kolom `round`.** Menambah konsep yang belum
  ada kebutuhannya; kalau memang butuh repost, Content barunya sudah
  merepresentasikan itu.

## Yang TIDAK berubah

Unggahan pada **platform berbeda** untuk Content yang sama tetap boleh —
itulah justru kasus yang paling umum (satu Content tayang di TikTok, lalu disalin
ke Threads dan Facebook). Yang dilarang hanya pasangan yang identik.
