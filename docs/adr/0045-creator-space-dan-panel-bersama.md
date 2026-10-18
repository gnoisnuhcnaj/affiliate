# Creator Space dan panel bersama

Tanggal: 2026-10-17
Status: diterima

## Context

User meminta tampilan panel portal owner sama dengan admin dan mengganti nama fitur menjadi Creator Space. Freelance merupakan status kerja, bukan nama fitur atau orang.

## Keputusan

- Canonical /creator-space dan /creator-space/login. Alias URL lama tetap redirect; grants legacy /freelance dan /freelance-review tetap dikenali. Viewer tetap tidak mendapat review staff.
- Creator adalah orang, Creator Space adalah fitur; tab Team → Creator. Nilai employment freelance dan label Status kerja Freelance tidak diganti.
- Staff dan owner reuse creatorSpaceColumns dan workspace preview/diskusi existing. Urutan kolom, filter status, tanggal WIB, border/scroll/trail sama. Owner tidak mendapat dropdown review/payment, import, atau link dashboard library; data tetap scoped server-side.
- Portal standalone full width tanpa sidebar staff. Tombol kiriman/revisi/logout owner tetap tersedia; kesamaan panel tidak berarti kesamaan izin.
- API internal, tabel/field database, namespace cookie/HMAC dan kode FR tetap kompatibel. Tidak memperluas eligibility status kerja, tidak migrasi akun atau secret.

## Verification

Regression grants canonical/legacy dan role gates, kolom shared dengan capability owner read-only, auth realm isolation, client boundary serta browser portal session. Tidak mengubah produksi atau credentials untuk pengujian.
