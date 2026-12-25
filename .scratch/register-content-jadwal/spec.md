# Add to Library: simpan sekaligus jadwalkan

**Status:** ready-for-human

Dialog Register Content (Creator Space dan + New Content) memilih akun, platform, caption, dan jadwal dalam satu langkah. Tampilan sudah dirancang dengan komponen yang ada dan tersimpan di `ui.patch` (`git apply .scratch/register-content-jadwal/ui.patch`). Belum dipasang ke kode aplikasi karena tombolnya belum menjadwalkan.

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
