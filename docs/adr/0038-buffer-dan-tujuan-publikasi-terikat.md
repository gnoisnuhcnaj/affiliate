# Buffer sebagai provider kedua dan tujuan publikasi terikat

Tanggal: 2026-10-11
Status: diterima
Memperluas: ADR-0035, ADR-0037
Digantikan sebagian: [ADR-0064](0064-kalender-penjadwalan-per-akun.md), 2026-11-01 — butir 3 publish-now diganti jadwal tanggal/jam eksplisit; binding dan uncertainty tetap berlaku.

## Konteks

User memilih Buffer sebagai alternatif PostNify untuk publikasi akun tim sendiri. Setup deployment harus dapat dilakukan admin dari tab Automate Tools tanpa akses terminal. Personal API key Buffer dapat mengakses beberapa organisasi; memilih organisasi pertama secara otomatis berisiko mempublikasikan ke ruang kerja yang salah.

ID postingan tidak unik lintas provider. Mengambil client default atau mengikuti tautan Akun saat ini untuk membaca pekerjaan lama dapat membaca/mempublikasikan melalui tool yang salah. Facebook Page Buffer juga tidak menjamin `name` adalah username, sehingga kesamaan nama tampilan bukan bukti identitas.

## Keputusan

1. Buffer memakai personal API key yang diisi pada dialog, inspect organisasi read-only, pilihan organisasi eksplisit, lalu validasi ulang dan penyimpanan key terenkripsi menggunakan CREDENTIALS_SECRET. Scope/label/revision disimpan terpisah di app_settings. Tidak ada key bawaan aplikasi, client storage, atau key yang dipublikasikan.
2. Satu organisasi Buffer per deployment pada tahap awal. Perubahan organisasi/pemilik dan penghapusan key ditolak selama publikasi Buffer submitting/progress/unknown; rotasi key untuk pemilik/organisasi yang sama tetap dapat dilakukan setelah validasi.
3. Threads dan Facebook Pages menjadi target otomatis awal. Channel TikTok/Shopee, komentar otomatis, future-date UI, dan analytics belum termasuk. Publish memakai `automatic` + `shareNow`. Nama Auto Schedule tetap alur publikasi sebagaimana glossary, bukan janji jadwal masa depan.
4. Threads dibandingkan menggunakan handle dari social externalLink yang dapat dipercaya. Facebook Page dipilih dan dikonfirmasi operator lewat native Page ID/link; server mengambil ulang fakta channel. Nama tampilan tidak dijadikan username palsu.
5. Provider/channel/organisasi dipin pada stage ketika claim sebelum network. Reconciliation memilih berdasarkan binding tersebut, bukan Akun yang sudah di-relink. Null binding legacy tetap milik PostNify. Metadata provider tetap client-safe; credential factories server-only.
6. Attachment benar-benar diteruskan berurutan dari Content/slide/video ke public R2 URL. Kombinasi video+foto/multiple video Buffer ditolak dengan fallback manual selama kemampuan mixed belum diverifikasi; tidak ada slide yang dibuang diam-diam. URL publik harus stabil dan HTTPS.
7. Timeout/response GraphQL ambigu sesudah mutation menandakan hasil belum pasti, tidak boleh otomatis retry. Buffer post ID disimpan terpisah dari native ID; Unggahan baru dibuat setelah permalink tersedia. Stage complete dan catatan Unggahan commit atomically.
8. Migration 0041 additive untuk target stage, native account confirmation, dan provenance Unggahan. Legacy postnify_* tidak di-rename/drop; data existing dipertahankan.

## Trade-off

- Satu organisasi lebih sederhana untuk operasional tim; tidak mendukung multi-organisasi bersamaan dan perubahan scope dibatasi agar pekerjaan lama tidak kehilangan akses.
- Konfirmasi Page membutuhkan keputusan operator, tetapi lebih jujur daripada memverifikasi username yang tidak diberikan API.
- Pin binding + migration menambah metadata, tetapi membuat pergantian provider/key tidak mengubah histori atau mengacaukan ID antar-provider.
- Komentar manual dan media mixed refusal membatasi automation, tetapi tidak menjanjikan fitur yang belum diuji atau mengirim Content tidak lengkap.

## Referensi kontrak

- https://developers.buffer.com/reference.md
- https://developers.buffer.com/guides/authentication.md
- https://developers.buffer.com/guides/posts-and-scheduling.md
- https://developers.buffer.com/guides/hosting-media.md

## Verifikasi

Contract tests memakai fake GraphQL dan key sintetis, DB PGlite in-memory, serta provider routing tests. Live publish bukan bagian QC otomatis. Browser QC dan validasi key nyata harus dilaporkan terpisah; jangan menyimpulkan akses akun dari keberhasilan mock tests.
