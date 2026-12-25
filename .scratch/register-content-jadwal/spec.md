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

Status keranjang dibaca dari `accounts.tiktok_cart_status`, yang sudah diisi per platform di halaman Account.

## Yang perlu dikerjakan setelah desain disetujui

1. Simpan caption kedua ke draft publikasi, lalu jadwalkan platform terpilih saat Content tersimpan. Bila penjadwalan gagal, Content tetap tersimpan.
2. `scheduleAllPlatformsForContent`: menerima daftar platform; Facebook/Threads tidak dilewati karena cross-post bila butuh link; Threads lewat Buffer.
3. `lib/mobile-upload-runner.ts`: TikTok selalu organik walau keranjang aktif.
4. Instagram tidak lagi mengirim komentar link.
5. Shopee tanpa keranjang dinonaktifkan dengan alasan.

## Belum diketahui

Apakah keranjang Instagram ikut muncul saat cross-post ke Facebook.

## Comments
