# Spec: Tracker Detail per Akun (feat/tracker-detail)

Sumber: permintaan user di session Claude, 2026-08-16 (transkrip).

## Kebutuhan

Halaman Posting Tracker (`/tracker`) dipertajam sehingga untuk setiap komentar yang tersebar agent terlihat, per akun Threads kita:

1. **Akun** mana yang berkomentar (sudah ada sebelumnya).
2. **Sudah comment di postingan apa** — target postingan teridentifikasi (sudah ada: link).
3. **Jam berapa** komentar diposting (sudah ada).
4. **Commentarnya apa** — teks komentar final yang dipakai (sudah ada: caption).
5. **Collection apa** yang dipakai (sudah ada).
6. **Isi postingan target**: nama akun pemilik postingan + isi teks postingannya. *(BARU)*
7. **Engagement metric** postingan target (likes, replies, reposts, quotes) — angka **pada saat komentar diposting**, eksplisit BUKAN realtime (user: "ga perlu realtime tapi angka di saat dia posting"). *(BARU)*
8. **Link ke postingan** tersebut (sudah ada).

## Batasan teknis yang disepakati

- Threads tidak punya API publik untuk membaca metrik/isi postingan → data dipungut **oleh Hermes agent lewat browser automation saat memposting komentar**, lalu dilaporkan balik ke dashboard.
- Kontrak API agent harus **additive / backward-compatible**: laporan lama tanpa field baru tetap diterima.
- Data engagement adalah snapshot satu momen (saat komentar diposting); tidak pernah di-update setelahnya.
- Baris lama (sebelum fitur ini) tanpa snapshot tetap tampil wajar.
- UI tetap 100% shadcn/ui native (aturan keras repo).

## Di luar scope

- Update engagement setelah komentar diposting (realtime maupun berkala).
- Integrasi API Threads (tidak tersedia).
