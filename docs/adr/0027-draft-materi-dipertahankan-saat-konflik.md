# Draft materi dipertahankan saat revisi bentrok, dan penimpaan harus dipilih sadar

Tanggal: 2026-09-17
Status: diterima

## Konteks

Materi Publikasi Bersama (CONTEXT.md) dipakai bersama oleh 3–5 staf. Penyimpanannya
dijaga **revisi**: klien mengirim `expectedRevision`, dan `savePublication` menolaknya bila
revisi di server sudah bergerak (`lib/publication-draft.ts`, WHERE pada UPDATE). Server
membalas **409**.

Sebelum perubahan ini, 409 ditangani dengan cara yang membuang pekerjaan operator:

1. Panel memanggil `load()` — mengganti **seluruh** `publications` (`auto-schedule-panel.tsx`).
2. Editor punya effect reset yang menyetel ulang caption, komentar, dan `commentBlocks`
   dari prop, lalu menghapus penanda `dirty`.
3. Karena `commentBlocks` bolak-balik lewat **jsonb**, setiap respons menghasilkan array
   yang baru di-parse — referensinya selalu berbeda walau isinya sama. Effect itu tidak
   punya cara membedakan "server mengirim salinan baru" dari "server mengirim isi lain",
   jadi ia selalu menyetel ulang.

Akibatnya, teks yang sedang diketik operator **hilang dari layar** tanpa peringatan, dan
penanganan kegagalan justru menjadi jalur kehilangan data. Gejala ini asimetris: `caption`
dan `commentText` adalah string sehingga perbandingan nilainya lolos, sedangkan kotak
komentar tidak — jadi bug-nya sulit dilacak.

Ada dua pilihan arah, dan keduanya punya korban:

- **Adopsi versi server** (perilaku lama): tulisan operator hilang, versi staf lain aman.
- **Pertahankan draft lokal**: tulisan operator aman, tetapi klik **Simpan** berikutnya
  menimpa versi staf lain — yang belum pernah ia lihat.

## Keputusan

**Draft lokal dipertahankan, dan penimpaan hanya terjadi lewat pilihan sadar.**

Rinciannya:

1. **Pindah Content selalu me-reset editor.** Editor tidak boleh menampilkan teks satu
   Content di bawah kode Content lain — ini tidak bisa ditawar.
2. **Refresh dengan draft belum tersimpan tidak menimpa editor.** `Periksa Status`,
   auto-post, dan unlock semuanya memanggil `load()`; selama `dirty` menyala, salinan lokal
   yang menang.
3. **Echo milik sendiri dikenali, bukan dianggap perubahan eksternal.** Respons sukses
   sebuah simpan turun kembali sebagai prop baru; membandingkan **nilai** (bukan referensi)
   membuat editor tahu isinya sama, sehingga status "Tersimpan" tidak langsung terhapus.
4. **Bentrok revisi memunculkan peringatan menetap** — bukan toast. Isinya menyatakan
   bahwa materi sudah diubah staf lain dan bahwa menyimpan akan menimpanya, dengan dua
   tombol: **Lihat versi terbaru** (buang draft lokal) dan **Simpan & timpa**.
5. **Materi terkunci dibedakan dari revisi bentrok.** Keduanya membalas 409, tetapi kunci
   tidak bisa ditimpa siapa pun. Menawarkan "Simpan & timpa" di sana akan menjanjikan
   sesuatu yang selamanya ditolak server, jadi jalur terkunci tetap memakai toast dan
   tidak memunculkan peringatan konflik.

Alasan memilih arah ini: **kehilangan tulisan yang sedang diketik itu senyap dan tidak bisa
dipulihkan**, sedangkan penimpaan selalu bisa dicegah oleh operator karena peringatannya
menetap di layar selama keputusan itu diambil. Peringatan yang hanya berupa toast tidak
cukup — ia bisa hilang dari layar sebelum operator sempat membacanya, dan klik Simpan
berikutnya akan menimpa tanpa konfirmasi.

## Konsekuensi

- Editor kini menyimpan tiga ref: nilai editor terkini, status `dirty`, dan Content yang
  sedang dipegang. Ketiganya dibaca lewat ref, bukan sebagai dependency, supaya effect reset
  bisa mengamati keadaan **terkini** tanpa ikut berjalan pada setiap ketikan.
- "Tersimpan" adalah klaim tentang server, jadi ia hanya dipasang bila isi editor saat
  respons tiba masih **sama persis** dengan yang dikirim. Bila operator mengetik selama
  request berjalan, draft tetap ditandai belum tersimpan — lebih baik meminta satu klik
  kedua daripada mengklaim teks terbaru sudah tersimpan lalu menghapusnya pada refresh
  berikutnya.
- Perbandingan blok dipakai dua kali (echo dan sisa-ketikan) sehingga ia tinggal sebagai
  fungsi murni `blocksEqual` di `lib/comment-blocks.ts`, diuji Vitest tanpa browser.
- Tiga `AccordionContent` memakai `h-auto!` (sisa pekerjaan 2026-09-16); geometri baris
  belum diverifikasi ulang di browser setelah perubahan ini.
