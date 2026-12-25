# Add to Library: simpan sekaligus jadwalkan

**Status:** selesai, kecuali butir 6 (link menyusul hasil cross-post; perlu HP nyata)

Dialog Register Content (Creator Space dan + New Content) memilih akun, platform, caption, dan jadwal dalam satu langkah. Keputusan akhir ada di ADR-0094; bagian di bawah adalah catatan rancangan.

## Aturan jalur link (keputusan user 2026-12-25)

| Platform | Keranjang aktif | Tanpa keranjang |
|---|---|---|
| TikTok | Organik dulu, keranjang menyusul | Organik saja |
| Shopee | Keranjang saat upload | Tidak dijadwalkan |
| Instagram | Keranjang saat upload | Caption saja, tanpa komentar link |
| Facebook | Keranjang saat upload | Link di komentar |
| Threads | Tidak ada keranjang | Link di caption kedua |

Facebook dan Threads tampil menjorok di bawah Instagram, sama seperti halaman Account. Tombol rantai menentukan apakah postingan utamanya ikut cross-post Instagram (biru) atau diposting sendiri (netral); nilai awal dari preferensi cross-post akun dan perubahan hanya berlaku untuk Content itu. Yang ikut Instagram tetap punya langkah link terpisah (komentar Facebook / caption kedua Threads).

Status keranjang dibaca dari `accounts.tiktok_cart_status`, yang sudah diisi per platform di halaman Account.

## Yang perlu dikerjakan setelah desain disetujui

1. Simpan caption kedua ke draft publikasi, lalu jadwalkan platform terpilih saat Content tersimpan. Bila penjadwalan gagal, Content tetap tersimpan.
2. `scheduleAllPlatformsForContent`: menerima daftar platform; menghormati pilihan cross-post per Content. Yang diposting sendiri: Facebook lewat HP, Threads lewat Buffer.
3. `lib/mobile-upload-runner.ts`: TikTok selalu organik walau keranjang aktif.
4. Instagram tidak lagi mengirim komentar link.
5. Shopee tanpa keranjang dinonaktifkan dengan alasan.

6. Link menyusul untuk postingan hasil cross-post: sistem harus menemukan postingan Facebook/Threads itu di HP lalu berkomentar. Belum ada; Threads belum punya driver HP. Perlu kalibrasi di HP nyata.
7. Sesuaikan `tests/paket-1-2-3-5-ui.test.tsx` dengan label tombol dan field baru.

## Belum diketahui

Apakah keranjang Instagram ikut muncul saat cross-post ke Facebook.

## Comments

- 2026-12-25: atas permintaan user, cross-post memakai pohon seperti halaman Account; dialog di HP menjadi satu layar penuh dengan judul dan tombol simpan menempel.

### Revisi label dan jadwal (2026-12-25, menggantikan bagian yang bertentangan di atas)

- Ikon rantai cross-post tepat di samping nama platform; sisi kanan hanya satu label: Keranjang langsung / Keranjang menyusul (hijau), Link di komentar / Link di caption 2 / Tanpa link (abu-abu). Tidak ada teks kedua di bawah nama. Shopee tanpa keranjang = Keranjang belum aktif dan tidak bisa dicentang.
- Jadwal: tombol berisi jam kosong terdekat, dibuka menjadi dialog Pilih Jadwal (kalender bertitik Tayang/Terjadwal + daftar jam 08-21 WIB). Satu baris = satu jam karena satu Akun memakai HP selama satu jam. Jam kosong diklik langsung memilih; jam terisi menampilkan kode Content, platform, dan status, termasuk Akun lain di HP yang sama. Hari yang lewat menjadi riwayat posting.
- Satu field Jadwal: menu "Pilih jadwal" / "Simpan tanpa jadwal" (user, 2026-12-25; menggantikan sakelar "Jadwalkan nanti").
- Butuh `GET /api/auto-schedule/account-calendar?account=&month=` (bentuk respons: `RegisterScheduleMonth`), karena kalender yang ada memakai queueId dan Content ini belum terdaftar. Harus memuat unggahan manual juga, dan `nextSlot` dihitung dengan `findNextAvailableDeviceSlot`. Server memeriksa ulang bentrok saat simpan. Endpoint ini BELUM dibuat; QC memakai data contoh.

### Gaya panel (2026-12-25, contoh dari user)

- Panel Register Content dan Pilih Jadwal memakai gaya Settings iOS: kartu membulat berkelompok, nama field di kiri, nilai abu-abu di kanan (panah atas-bawah = menu, panah kanan = buka layar), garis tipis antar baris, judul di tengah, tombol tutup/kembali bulat di kiri, sakelar hijau. Label platform menjadi teks biasa: "Link komentar" dan "Link caption 2" supaya muat di layar 360px.
- Hanya kelas gaya (`lib/settings-list-styles.ts`) di atas Field/Select/Switch shadcn. `CreatorPicker`, `ContentTagPicker` (`row`) dan `ContentProductsTable` (`list`) mendapat opsi; pemakai lain tidak berubah.
- Pesan wajib isi tampil di bawah nama field pada baris yang sama.
- Dialog lain di aplikasi belum memakai gaya ini.

### Bar melayang dan jadwal lebih luas (2026-12-25)

- Bar atas transparan dengan blur yang memudar: tombol kaca bulat, judul rata kiri, pil kaca di kanan. Register Content: cincin jumlah data wajib yang terisi (x/5). Pilih Jadwal: "Slot terdekat" (kembali ke jam kosong terdekat).
- Tombol simpan melayang di bawah; area sekitarnya transparan dan tidak menghalangi klik ke baris di belakangnya. Menggantikan judul di tengah dan footer solid.
- Pilih Jadwal desktop: sampai 72rem x 56rem, sehingga jam 08-21 terlihat tanpa menggulir di layar 1440x900.

### Dipasang ke aplikasi (2026-12-25)

- Berbeda dari rancangan: rantai cross-post hanya penanda (ikut pengaturan akun), keranjang Instagram/Facebook "manual", carousel "Posting manual". Alasan di ADR-0094.
- Pilih Jadwal desktop: kartu kalender dan daftar jam sama tinggi, judul keduanya segaris.
