# 04 — Jenis Content reel (video)

**What to build:** Registrasi Content jenis **reel**: form menerima file video besar yang
ter-upload langsung ke bucket via presigned multipart URL (melewati batas body server),
dengan progres terlihat. Video bisa dipratinjau/diputar dari Library Content dan detail —
streaming lewat pola proxy app yang sama seperti foto. Validasi jenis diperluas: reel wajib
punya video.

**Blocked by:** 03

**Status:** ready-for-human

- [x] Presigned multipart upload langsung client→bucket untuk video (batas praktis ±500MB), termasuk persiapan CORS bucket yang terdokumentasi di panduan deploy
- [x] Form registrasi menerima jenis reel: pilih video → upload via presigned → simpan filename
- [x] Servis validasi: reel wajib video, single/carousel tidak boleh membawa video
- [x] Playback video di Library/detail via proxy streaming (cache immutable seperti foto)
- [x] Gagal di tengah upload tidak meninggalkan objek yatim (abort multipart saat batal/error)
- [x] Test servis di seam PGlite: validasi jenis reel; test unit penyusunan presigned URL & key
- [ ] QC browser lolos: upload video contoh + playback (task space Affiliate-QC, tab ditutup semua)

**Catatan implementasi:** dedupe `@smithy/core`/`@smithy/types` via `overrides` di `pnpm-workspace.yaml`
(duplikasi versi membuat tsc menolak `getSignedUrl(client)`); `updateContent` kini mengembalikan key media
yang tidak lagi dirujuk agar PATCH menghapusnya dari bucket (mencegah objek yatim saat edit media).

## Comments

- 2026-12-24: kode selesai; tersisa QC browser dengan object storage aktif.
