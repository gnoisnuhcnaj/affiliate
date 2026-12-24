# Spec: /auto-schedule dua panel (daftar Content + rincian)

Status: superseded (2026-12-24) — ADR-0028

Melanjutkan [spec.md](./spec.md) — fitur Antrean Auto Schedule yang sudah jalan. Spec ini
hanya mencakup **perombakan tampilan dan pembentukan antrean**. Hal yang tidak disebut di
sini berarti tidak berubah dan tetap mengikuti spec.md.

Dua keputusan yang mendasarinya sudah tercatat sebagai ADR, dan ADR itu mengikat:

- [ADR-0023](../../docs/adr/0023-antrean-dibentuk-saat-menulis.md) — antrean dibentuk saat
  menulis, bukan saat membaca; tombol "Bangun Ulang Antrean" dihapus.
- [ADR-0024](../../docs/adr/0024-tata-letak-dua-panel-auto-schedule.md) — tata letak dua
  panel; konvensi baru di repo ini, dengan alasan kenapa `Drawer` tidak cukup.

## Problem Statement

Halaman `/auto-schedule` hari ini berupa satu tabel datar: satu baris per Content × platform
tujuan. Karena satu Content bisa muncul sebagai dua baris terpisah (misalnya satu untuk
Threads, satu untuk Shopee), daftar itu terbaca seperti dua pekerjaan berbeda padahal itu
satu Content. Pertanyaan yang sebenarnya ditanyakan staf — **Content mana yang belum selesai
disalin?** — tidak bisa dijawab dengan melihatnya.

Ada masalah kedua yang lebih sunyi. Antrean hanya terisi kalau seseorang ingat menekan
"Bangun Ulang Antrean". Tanpa itu, halaman menampilkan antrean kosong untuk Content yang
seharusnya sudah memenuhi syarat. Jadi halaman yang dirancang untuk menjawab "apa yang belum
kukerjakan" justru bisa menjawab "tidak ada" padahal ada.

## Solution

`/auto-schedule` dipecah menjadi dua panel yang lebarnya bisa digeser.

**Panel kiri — daftar.** Satu kartu per **Content**, bukan per pasangan Content × platform.
Setiap kartu menampilkan preview Content di kiri dan status tiap platform tujuan di kanan,
sehingga satu Content yang masih berutang Threads dan Shopee tampil sebagai **satu** kartu
dengan dua status — bukan dua baris kembar. Filter di kepala panel membatasi daftar ke yang
memang perlu ditindaklanjuti.

**Panel kanan — rincian.** Saat belum ada Content yang dipilih, ia menampilkan ringkasan
metrik: jumlah baris per status dan sebaran antrean per platform. Memilih sebuah Content di
kiri **menggantinya** dengan rincian Content itu beserta **seluruh** aksinya — menyetujui,
melaporkan manual, memperbaiki unggahan. Ada tombol kembali ke ringkasan.

**Antrean terisi sendiri.** Baris lahir saat data yang menjadi prasyaratnya ditulis — bukan
saat halaman dibaca. Tombol "Bangun Ulang Antrean" dihapus. Bagi staf, artinya: buat
Content, dan barisnya sudah ada di sana.

**Lapor Manual meluas.** Menutup baris dengan tangan kini tersedia untuk **semua** platform,
sejak baris berstatus menunggu — bukan hanya untuk platform yang tak bisa diposting mesin.
Mesin yang gagal pun bisa diselesaikan dengan tangan. Formnya menerima field lengkap, sama
dengan form Unggahan, minus produk yang tetap dibawa dari baris.

## User Stories

1. As an editor, I want one card per Content instead of one row per Content × platform, so that a Content owing Threads and Shopee reads as one piece of work.
2. As an editor, I want to see the Content preview on its card, so that I recognise it by sight rather than by reading a code.
3. As an editor, I want a reel's card to show its video frame, so that a reel does not appear as an empty card.
4. As an editor, I want to see every target platform's status inside one Content card, so that I can tell at a glance what that Content still owes.
5. As an editor, I want the queue to fill in by itself when I create Content, so that I no longer have to remember to press a button.
6. As an editor, I want the "Bangun Ulang Antrean" button gone, so that an empty queue means there is genuinely nothing to do.
7. As a viewer, I want the queue to stay read-only for me, so that the automatic build does not make me a writer by accident.
8. As an editor, I want the list filtered to what needs action by default, so that opening the page shows me work instead of history.
9. As an editor, I want to filter to Dikirim, Selesai, or Semua, so that I can inspect the queue's past when I need to.
10. As an editor, I want to see a summary of counts per status when nothing is selected, so that the right panel is never a blank box.
11. As an editor, I want to see how the queue is spread across platforms, so that I can spot a platform where work is piling up.
12. As an editor, I want the backlog notice to appear only when backlog is non-empty, so that a clean queue is not permanently annotated.
13. As an editor, I want to select a Content and see its full detail, so that I can decide per platform.
14. As an editor, I want all actions in the detail panel, so that the list stays narrow and scannable.
15. As an editor, I want a way back to the summary, so that I am not stuck in a detail view.
16. As an editor, I want to resize the two panels by dragging, so that I can give the detail more room when a caption is long.
17. As an editor, I want the panels to remember their sizes, so that I don't re-drag them on every visit.
18. As an editor, I want the page to fit one screen with scrolling inside the cards, so that dragging the handle stays meaningful.
19. As an editor, I want the panels stacked on a narrow screen, so that neither becomes unreadable.
20. As an editor, I want to approve a single platform from the detail panel, so that bulk approval's removal does not cost me precision.
21. As an editor, I want to report a manual upload for Threads or Facebook while it is still waiting, so that a platform I cannot wait for does not block me.
22. As an editor, I want to close a failed row by hand, so that a row the engine keeps failing on has a way out.
23. As an editor, I want the manual form to capture the caption, date, PIC, music, and notes, so that the Unggahan it creates matches what I actually posted.
24. As an editor, I want the manual form to reject a link from another platform, so that a Threads row cannot be closed with a Shopee URL.
25. As an editor, I want the products carried from the queue row, so that the Unggahan markets what the Content features.
26. As an editor, I want to reopen a completed row and correct it, so that a mistyped link can be fixed.
27. As an editor, I want a correction to update the existing Unggahan, so that one piece of work does not become two publications.
28. As an editor, I want the row's caption and date editable before approving, so that a platform needing different wording can still be handled.
29. As an editor, I want the detail panel to show the published URL once out, so that I can verify the result.
30. As an editor, I want a failed row to show its reason in the detail, so that I know what went wrong before retrying.

## Implementation Decisions

- **Seluruh logika baru hidup di `lib/`; route tetap setipis sekarang.** Repo ini punya 57
  berkas test dan **tidak ada satu pun yang mengimpor route handler** — jadi logika yang
  berada di route adalah logika yang tidak teruji. Konfigurasi test juga membatasi
  `include` ke `tests/**/*.test.ts` dengan `environment: 'node'`, sehingga test komponen
  React tidak dimungkinkan tanpa mengubahnya.

- **Satu seam baru: modul pembentuk antrean.** Fungsi di `lib/api-auto-schedule.ts` yang
  menerima koneksi database dan satu Content id, lalu menjalankan pembentukan untuk Content
  itu saja. Dipanggil dari tiga titik penulisan Unggahan. Diuji dengan PGlite — seam yang
  sudah dipakai `tests/api-auto-schedule.test.ts`, tanpa HTTP dan tanpa DOM.

- **Satu seam baru lagi: pengelompokan payload.** Fungsi murni di `lib/` yang menerima
  baris antrean plus data Content dan mengembalikan struktur terkelompok per Content. Murni
  berarti diuji tanpa database sama sekali — cukup beri array, periksa hasilnya. Ini
  mengikuti prior art terdekat: `lib/auto-schedule.ts` adalah kumpulan fungsi murni yang
  diuji di `tests/auto-schedule.test.ts`.

- **Logika Lapor Manual dipindah dari route ke `lib/`.** Hari ini ia hidup di
  `app/api/auto-schedule/report-manual/route.ts` (validasi link, pembuatan atau pembaruan
  Unggahan, pencatatan selesai) dan karena itu sama sekali tidak teruji. Memindahkannya ke
  `lib/` adalah satu-satunya cara field baru yang kita buka — PIC, musik, catatan, tanggal —
  punya test. Route yang tersisa hanya membaca body dan memanggil fungsi itu.

- **Bentuk payload `GET /api/auto-schedule` dirombak** menjadi terkelompok per Content.
  Setiap kelompok memuat id Content, `contentCode`, dan kunci berkas pratinjau; di
  dalamnya, baris-baris antrean Content itu. Alasan pengelompokan dilakukan di server, bukan
  di klien: pengelompokan punya aturan (urutan status, penanganan Content tanpa
  `contentCode`) dan aturan yang hidup di klien tidak bisa diuji.

- **Pratinjau memakai `filename ?? video_filename`.** Jenis Content ditentukan dari media
  saat unggah: untuk `reel`, kolom `filename` kosong dan kunci video ada di
  `video_filename`. Pratinjau yang hanya membaca `filename` akan menampilkan kartu kosong
  untuk setiap reel.

- **Baris antrean yang dikirim ke klien dilebarkan.** Hari ini klien menerima hanya delapan
  field dan membuang `productIds`, `externalPostId`, dan `unggahanId` padahal API
  mengirimkannya. Rincian di panel kanan butuh ketiganya — terutama `productIds`, karena
  Lapor Manual memakainya untuk mengisi produk Unggahan yang dibuatnya.

- **Lapor Manual terbuka untuk semua platform sejak status `pending`.** Saat ini syaratnya
  "platform tidak bisa diposting mesin DAN status bukan `progress`", sehingga baris Threads
  atau Facebook yang gagal hanya punya tombol ulang-kirim. Syarat baru: platform apa pun,
  status apa pun selain `progress`. Validasi bahwa link harus berasal dari platform baris
  itu tetap berlaku, jadi membukanya tidak membuka celah lintas-platform.

- **Field Lapor Manual: URL, tanggal, caption, PIC, musik, catatan.** Produk **tetap** dari
  baris antrean. Daftar produk baris berasal dari Content pada saat baris dibentuk;
  mengubahnya di sini akan membuat baris itu tidak lagi cocok dengan Content-nya. Kalau
  produknya salah, tempat memperbaikinya adalah halaman Content.

- **Satu komponen form untuk dua keadaan.** Membuat laporan baru dan mengoreksi yang sudah
  `completed` memakai komponen yang sama; yang membedakan hanya label tombolnya ("Laporkan
  Manual" vs "Perbaiki Unggahan") dan nilai awalnya. Koreksi memperbarui Unggahan yang ada
  di tempat, tidak pernah membuat yang kedua.

- **Persetujuan massal dihapus.** Yang dipilih kini adalah Content, tetapi yang disetujui
  adalah Content × platform — sehingga kotak centang di baris daftar kehilangan tempatnya.
  Kapasitas antrean masih kecil, dan satu tombol untuk menyetujui seluruh antrean akan
  mengirim semuanya ke mesin tanpa tinjauan caption per baris. Ini mudah dikembalikan bila
  antrean kelak tumbuh, dan tercatat di ADR-0024.

- **`upsertQueueRows` tidak diubah: tetap tambah-saja.** Baris yang sudah ada dibiarkan,
  sehingga caption yang diedit manusia atau status yang sudah maju tidak pernah tertimpa
  pembentukan ulang. Inilah yang membuat pembentukan otomatis aman dijalankan berulang kali
  — diuji di `tests/api-auto-schedule.test.ts`.

- **Definisi `completed` tidak diubah.** Ia tetap berarti "mesin mengonfirmasi tayang dan URL
  tersedia". Tidak ada status kelima dan tidak ada flag turunan: `completed` tanpa URL tetap
  tidak bisa lahir, karena satu-satunya penulisnya mengisi `publishedUrl` bersamaan dengan
  statusnya.

- **Tata letak memakai komponen shadcn `resizable`.** Komponen ini belum terpasang, dan
  `react-resizable-panels` belum ada di `package.json` maupun lockfile — dipasang lewat
  `pnpm dlx shadcn@latest add resizable`, jalur yang disetujui aturan repo bahwa komponen UI
  wajib 100% shadcn native. Ukuran panel disimpan oleh `autoSaveId` bawaan komponen.

- **Tinggi dipatok satu layar; yang bergulir adalah isi kartu.** Kalau halaman ikut
  bergulir, kedua panel bergerak bersamaan dan gagang geser kehilangan maknanya. Idiom
  gulir internal mengikuti yang sudah ada di repo: `min-h-0 flex-1 overflow-y-auto`.

- **Di bawah 768px panel bertumpuk**, memakai prop arah komponen resizable — bukan CSS
  khusus. Panel kiri penuh; memilih Content menggantikan tampilan dengan panel kanan,
  lengkap dengan tombol kembali.

- **Hierarki visual dipisah, bukan diulang.** Panel memakai border dan sudut 20px — sama
  dengan kartu galeri, sehingga tidak menciptakan nilai radius baru. Kartu Content di
  dalamnya **tanpa** border, memakai latar `"muted"` dan sudut lebih kecil, dan jarak antar
  kartu 8px. Dua tingkat border yang bersarang akan terbaca sebagai kotak di dalam kotak.

- **Dokumentasi API diperbarui bersamaan dengan perubahan payload.** Aturan repo: berkas
  spesifikasi OpenAPI adalah sumber kebenaran tunggal dan harus mencerminkan endpoint yang
  benar-benar hidup. Mengubah bentuk respons tanpa memperbaruinya meninggalkan dokumentasi
  yang menggantung.

## Testing Decisions

- **Yang diuji adalah perilaku luar, bukan detail dalam.** Untuk pembentukan antrean: baris
  apa yang muncul setelah sebuah Unggahan tercatat, dan berapa kali pun dipanggil tidak
  pernah menggandakan atau menimpa. Untuk pengelompokan: diberi array baris, hasilnya
  terkelompok dan terurut seperti yang diharapkan. Bukan fungsi mana yang dipanggil atau
  urutannya.

- **Prior art yang diikuti:** `tests/api-auto-schedule.test.ts` (PGlite, helper
  `createTestDb`, penanaman baris lewat penyemaian langsung) dan `tests/auto-schedule.test.ts`
  (fungsi murni, tanpa database, tanpa HTTP). Dua pola ini menutupi semua yang diuji di sini.

- **Pembentukan otomatis diuji pada ketiga titik penulisannya**, karena masing-masing
  berbeda: pembuatan Content menghasilkan Unggahan TikTok di dalam transaksi yang sama,
  sedangkan pengisian backlog menghasilkan Unggahan untuk Content yang sudah ada.

- **Idempotensi diuji secara eksplisit.** Pembentukan otomatis berjalan setiap kali sebuah
  Unggahan ditulis, jadi pemanggilan berulang adalah keadaan normal, bukan keadaan
  istimewa. Caption yang diedit manusia harus selamat darinya.

- **Pengelompokan diuji pada Content tanpa `contentCode`.** Baris warisan boleh memilikinya
  kosong, dan pengelompokan tidak boleh gagal atau menggabungkan dua Content hanya karena
  keduanya kehilangan kode.

- **Pratinjau diuji pada jenis `reel`.** Kunci media berada di kolom yang berbeda untuk
  reel, dan kartu kosong pada reel adalah kegagalan yang tidak akan terlihat di data uji
  yang kebetulan hanya berisi foto.

- **Lapor Manual diuji pada platform yang bisa diposting mesin** — baris Threads dan
  Facebook berstatus menunggu, yang hari ini ditolak. Ini kasus yang sengaja dibuka, jadi
  ia harus punya test yang gagal bila syaratnya kembali menyempit.

- **Lapor Manual diuji menolak link lintas-platform**, mengikuti test validasi yang sudah
  ada. Membuka fitur ke semua platform tidak boleh membuka celah ini.

- **Koreksi diuji tidak menggandakan Unggahan.** Mengirim ulang baris yang sudah `completed`
  harus memperbarui Unggahan yang sama, bukan menambah publikasi kedua untuk satu
  pekerjaan.

- **Tata letak UI tidak diuji dengan Vitest.** Sesuai kebiasaan repo: verifikasi lewat QC
  browser di task space `Affiliate-QC`, dengan assertion DOM — bukan tangkapan layar. Task
  space ditutup setelah selesai.

## Out of Scope

- **Menangani unggahan yang muncul di platform tujuan di luar Auto Schedule.** Dari
  pengoperasian nyata, staf tidak pernah mengunggah lewat `/uploaded` untuk pekerjaan ini.
  Kita tidak menulis kode untuk keadaan yang tidak ada. Kalau kelak itu terjadi, barisnya
  tetap tampil sebagai pekerjaan yang belum selesai — itu kelihatan, bukan salah diam-diam.

- **Menarik kembali baris antrean saat Unggahan TikTok dihapus.** Celah ini sudah ada
  sebelum perubahan ini dan sengaja tidak ditambal, agar perubahan tetap kecil. Tercatat di
  ADR-0023.

- **Sinkronisasi berkala** untuk mengubah baris `progress` menjadi `completed`. "Periksa
  Status" tetap manual. Tidak ada scheduler di aplikasi ini, dan ADR-0021 secara eksplisit
  menunda keputusan siapa yang menjalankannya.

- **Persetujuan massal.** Dihapus, bukan ditunda — tetapi mudah dikembalikan bila antrean
  tumbuh. Tercatat di ADR-0024.

- **Membawa tata letak dua panel ke halaman lain.** Ini bukan preseden otomatis. Sampai ada
  alasan yang sama kuatnya — daftar dan rincian harus terlihat bersamaan — halaman lain
  tetap memakai tabel + `Drawer` dari kanan.

- **Test komponen React.** Konfigurasi test membatasi `include` ke `.ts` dengan lingkungan
  `node`. Mengubahnya berarti menyentuh 57 berkas test yang sudah ada, untuk manfaat yang
  belum sebanding.

- **Metrik historis di panel ringkasan.** Yang ditampilkan dihitung dari baris antrean yang
  sudah dimuat. Tren tayang tujuh hari butuh data historis yang tidak dikembalikan endpoint
  ini, dan menambahnya adalah pekerjaan tersendiri.

## Further Notes

**Mengapa ukuran panel disimpan.** Panel geser yang ukurannya lupa setiap kali halaman
dibuka terbaca sebagai rusak. Menyimpannya memakai `autoSaveId` bawaan komponen — bukan
mekanisme penyimpanan buatan sendiri.

**Mengapa ringkasan jadi keadaan dasar panel kanan.** Sebelumnya panel itu akan kosong
sampai seseorang memilih sesuatu, dan kotak kosong di sebelah daftar terbaca seperti
halaman yang gagal dimuat. Ringkasan membuat panel itu langsung berguna, sekaligus menjadi
tempat yang wajar untuk memperlihatkan bahwa antrean menumpuk di satu platform.

**Mengapa pengelompokan dilakukan di server.** Selain bisa diuji, ia juga mengurangi
pekerjaan klien: satu Content dengan tiga platform tujuan dikirim sekali sebagai satu
kelompok, bukan tiga baris yang harus disatukan kembali di browser.

## Comments

- 2026-12-24: halaman `/auto-schedule` dua panel digantikan Workspace tiga panel.
