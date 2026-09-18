# 01 — Aturan baris Workspace dan endpoint daftar

**What to build:** Sebuah endpoint baru yang mengembalikan **seluruh** library — bukan hanya
Content yang punya baris antrean — masing-masing lengkap dengan keadaan tiap platform
tujuan. Inilah yang membuat panel kiri Workspace bisa menampilkan Content yang belum pernah
keluar dari TikTok, dan sekaligus menjawab "apa yang belum selesai" tanpa berpindah halaman.

Aturan penyusunannya hidup di modul murni yang diuji, bukan di dalam komponen: satu fungsi
menyusun baris per Content, satu fungsi menentukan keadaan satu chip platform. Keduanya
dipakai bersama oleh endpoint dan panel kiri, sehingga tidak dapat menyimpang.

Endpoint lama `/api/auto-schedule` **tidak diubah** — halaman lamanya dibekukan sengaja
(ADR-0028). Endpoint baru ini menyusun ulang fungsi yang sudah ada.

Catatan: `docs/openapi.json` **tidak** disentuh. Spec itu khusus API agent (seluruh isinya
`/api/agent/*`), sedangkan endpoint ini dipakai dashboard — sama seperti `/api/auto-schedule`
yang juga tidak ada di sana.

**Blocked by:** None — can start immediately

**Status:** selesai — 13 tes, endpoint + payload bersama, terbukti dengan data nyata

- [x] Endpoint baru mengembalikan seluruh item library, termasuk yang tidak punya satu pun
      baris antrean
- [x] Setiap baris membawa keadaan tiap platform tujuan dalam urutan platform yang sudah
      ditetapkan proyek — bukan urutan yang ditentukan di sini
- [x] Content yang belum pernah tayang di sebuah platform dibedakan dari Content yang sudah
      tayang di sana tetapi tidak punya baris antrean; yang kedua tidak dilaporkan sebagai
      gagal
- [x] Content yang belum pernah tayang di platform sumber tetap muncul dengan keadaannya
      sendiri, bukan disembunyikan
- [x] Reel memakai kunci video sebagai media pratinjaunya, bukan kolom foto yang kosong
- [x] Aturan penyusunan baris dan keadaan chip hidup di modul murni, dan komponen panel kiri
      memakai modul yang sama — bukan salinannya
- [x] Tes murni menutup: Content tanpa antrean tetap muncul, Content ber-antrean tetap
      dikelompokkan seperti sebelumnya, urutan chip mengikuti urutan platform proyek, reel
      memakai kunci video, dan platform yang sudah tayang tanpa baris tidak terbaca gagal
- [x] `pnpm test`, `pnpm lint`, dan pemeriksaan tipe bersih
