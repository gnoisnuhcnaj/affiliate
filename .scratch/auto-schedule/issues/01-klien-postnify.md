# 01 — Klien Postnify (satu seam)

**What to build:** Satu klien Postnify yang bisa dipanggil aplikasi untuk mengirim unggahan ke
platform tujuan, membaca statusnya, dan mendaftar integration yang terhubung. Klien
didefinisikan sebagai antarmuka yang **di-inject** ke logika antrean (tiket 02), sehingga
seluruh alur bisa diuji tanpa HTTP, DOM, atau database.

Ini adalah satu-satunya seam pengujian untuk fitur ini — disengaja, dan sudah disetujui.
Mengganti mesin di masa depan berarti modul baru, bukan perubahan di halaman atau schema.

**Blocked by:** None — can start immediately.

**Status:** resolved

- [ ] Mengirim post ke satu integration, menerima kembali id post di mesin
- [ ] Membaca status satu post: `state`, `releaseId`, dan `releaseURL`
- [ ] Mendaftar integration yang terhubung beserta `profile`-nya
- [ ] Autentikasi lewat header `Authorization` dengan nilai **mentah** — bukan skema `Bearer`
- [ ] Kunci API dibaca dari environment; klien menolak dipakai bila tidak dikonfigurasi
- [ ] Galat jaringan dan respons tak terduga diterjemahkan jadi kegagalan yang bisa dibedakan, bukan dilempar mentah
- [ ] Test memakai **bentuk respons rekaman nyata** dari `.scratch/auto-schedule/findings-postnify-api.md`:
      kirim → array berisi id; baca → objek berisi array `posts`
- [ ] Test tidak menyentuh HTTP, DOM, atau database — klien palsu di-inject
- [ ] `pnpm test` hijau

## Comments

- **Sumber kebenaran bentuk respons**: `.scratch/auto-schedule/findings-postnify-api.md`.
  Jangan mengarang bentuk respons. Yang terekam: kirim mengembalikan **array**
  `[{postId, integration}]`; baca mengembalikan **objek berisi array**
  `{posts:[{id, state, releaseURL, releaseId, …}]}`. Bentuk ini tidak intuitif dan
  mengarangnya adalah cara tercepat membuat test yang hijau tapi salah.
- **Jebakan terekam**: `startDate`/`endDate` pada endpoint baca wajib ISO 8601 **lengkap
  dengan milidetik**; tanpa milidetik server menolak dengan 400.
- **Jebakan terekam**: Python `urllib` mendapat 403 pada API ini; `curl` dan fetch Node
  berhasil. Bila menguji manual, pakai curl — bukan berarti produksi harus curl.
- **Jebakan terekam**: hapus post mengembalikan `{"error":true}` dengan HTTP **200**. Jangan
  membaca 200 sebagai keberhasilan.
- Belum terjawab dan **jangan diasumsikan**: apakah semua platform mengisi `releaseURL`
  bersamaan dengan `PUBLISHED` (terbukti untuk Threads; dokumentasi tidak menjanjikannya
  untuk platform lain, dan menyebut `posts:missing` + `posts:connect` untuk sebagian
  platform). Tiket 02 memilih menunggu URL, bukan menunggu status saja.
