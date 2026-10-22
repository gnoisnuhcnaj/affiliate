# Portal Freelance terisolasi dan review berversi

Tanggal: 2026-10-15
Status: diterima

## Pembaruan dan pengganti

Route/nama fitur mengikuti ADR-0045 (Creator Space). Onboarding login mengikuti ADR-0054, bukan admin-input password pada checkpoint awal. Alur impor gabungan pada ADR ini digantikan dua tahap upload/register oleh ADR-0055; key staging/final dan promosi folder diperluas ADR-0056. Ini bukan dukungan impor folder Google Drive: sumber tetap satu file publik. Batas downloader/security di bawah tetap berlaku kecuali dinyatakan diganti. Implementasi lokal baru bukan bukti deploy atau network Drive/R2 live.

## Context

User meminta login individual freelancer, hanya akses kiriman sendiri, review admin/editor, riwayat reject/revisi dan Auto Register approved media dari file Drive publik ke library/R2. Freelancer dikelola pada Team tab Freelance dan ditautkan ke Creator Freelance.

## Keputusan

- Identitas freelancer terpisah dari staff: cookie freelance_session, format token dan HMAC domain tersendiri. Token tidak valid sebagai dash_session bahkan bila ID sama. Portal fail-closed tanpa secret pada development maupun production, fresh DB profile/Creator gate per request. Reset/edit profil menaikkan sessionVersion dan mencabut sesi lama.
- Revisi keputusan2026-10-16: satu halaman /freelance bernama Hasil Editing. Valid freelancer mendapat portal milik sendiri tanpa sidebar; staff editor/admin mendapat review dengan shell dashboard. /freelance-review redirect ke URL canonical; API review tetap /api/freelance-review dan fresh role gate terpisah, bukan endpoint portal. Cookie freelancer invalid tidak jatuh ke synthetic admin development. Page grants legacy dipetakan kompatibel. Brand projection portal hanya nama, bukan produk/credential dashboard. Public media existing tetap public; cookie freelancer tidak memberikan izin baru.
- Submission latest pointer/state diserialkan transaction lock; revision/link dan review_events append-only. Reviewer CAS revision menolak keputusan usang. Need Review boleh revisi; Approve terkunci. Alasan Reject wajib.
- Auto Register admin-only claim durable, snapshot revision+metadata, download bounded, validate media signatures dan upload R2 streaming; commit Content/produk/source link/attempt completed atomic. Response commit hilang tetap unknown dan tidak otomatis retry/delete media yang mungkin attached. Satu kiriman satu Content, bukan Unggahan/publikasi.
- Downloader anonymous public Drive terbatas drive.google.com dan drive.usercontent.google.com, manual bounded redirect, IPv4 DNS pinned public addresses, byte/deadline caps, reject HTML/login/konfirmasi/abuse/quota. Tidak OAuth/konfirmasi-bypass/folder import. Official Drive API download normally OAuth; anonymous direct URL availability bukan jaminan kontrak Google.
- Migration0047 additive lima tabel, tidak mengubah credential staff atau menyalin production. Penghapusan data/kunci bukan bagian fitur.

## Trade-off

Namespace auth terpisah membutuhkan login portal khusus tetapi menjaga GET staff signature-only tidak menerima token freelancer. History/version menambah data tetapi keputusan tidak hilang saat revisi. Public import membatasi jenis file/CDN dan tetap bisa gagal oleh provider; keamanan target lebih penting daripada mengikuti redirect internet bebas. Local login limiter bersifat per-process, bukan janji distributed rate limiting.

## References

https://developers.google.com/workspace/drive/api/guides/manage-downloads — files.get alt=media dan webContentLink berbasis izin; public anonymous download tidak dijamin.

## Validation status

Focused auth/domain/import tests memakai fake downloader/storage; no live Drive/R2 test dilakukan. Browser actual role/isolation QC, full suite/build, network/error boundary expansion masih wajib sebelum menyatakan release siap.
