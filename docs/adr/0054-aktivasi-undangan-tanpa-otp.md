# Aktivasi undangan tanpa OTP

Tanggal: 2026-10-21
Status: diterima; implementasi dan verifikasi lokal selesai; kode di-commit2005684 pada cleanup/auth-native-accounts, belum di-push/deploy
Menggantikan: persyaratan verifikasi email sebelum aktivasi pada ADR-0053, bukan model invitation-only atau pemisahan realm

## Pembaruan kebijakan password — 2026-10-23

User meminta minimum5; setelah batas bawah Supabase Auth upstream6 dijelaskan, user memilih minimum **6 karakter**, maksimum256. Policy dipakai bersama oleh form dan server untuk pembuatan/reset Staff, Creator dan owner; login credential existing tidak diberi batas baru. Risiko password lebih mudah ditebak pada login tanpa MFA telah disampaikan. Operator harus memeriksa `GOTRUE_PASSWORD_MIN_LENGTH=6` pada Auth self-hosted sebelum mengklaim password6 berhasil di produksi; patch aplikasi tidak mengubah provider otomatis. Persyaratan12 pada ADR/checkpoint lama adalah historis. Tidak ada perubahan/reset password existing.

## Pengganti bantuan akses

ADR-0057 (2026-10-23) mengizinkan company owner+app admin menetapkan password akun existing dari dialog Edit Team tanpa SMTP. Ini mengganti larangan admin-set-password/email-only assistance, bukan policy onboarding undangan atau status email-unverified.

## Keputusan

User memilih aktivasi langsung tanpa pengiriman email/OTP. Admin tetap membuat link privat24jam sekali claim, penerima mengisi First Name dan Last Name wajib, email valid format serta password sendiri. Username otomatis/stabil; Staff mendapat Viewer dan grant aplikasi, Creator hanya portalnya. Tidak ada public signup, auto-adopt email atau sesi aplikasi otomatis setelah pendaftaran; penerima diarahkan login biasa memakai Username atau Email + password.

Provider `provisionInvited` melakukan admin.createUser dengan `email_confirm:true` sebagai kebutuhan teknis Supabase password login. Ini **bukan bukti kepemilikan inbox**. Server app_metadata mencatat `provisioning_source:invitation`, operationId dan `email_ownership_verified:false`. Aplikasi mempertahankan `iam.provision_operations.emailOwnershipConfirmed:false` dan menampilkan email belum terverifikasi, tidak memakai provider confirmation timestamp sebagai bukti ownership.

Reservasi local principal/IAM dilakukan atomic sebelum remote create. UUID yang diketahui disimpan sebelum inspect/finalize. Finalisasi memeriksa exact UUID/email/operation/provenance, current owner authority, claimant-cookie binding, expiry/revoke dan principal snapshot; baru aktifkan Staff/Creator dengan grant sesuai realm. Hasil ambigu tetap uncertain dan tidak retry create/delete/adopt remote. Signup OTP/resend API dan langkah UI dihapus; recovery email terpisah tetap tersedia hanya untuk identity dengan bukti ownership sebelumnya.

Kesiapan undangan kini memakai konfigurasi Supabase/admin/session/encryption, **tidak bergantung SMTP atau AUTH_SELF_SERVICE_ENABLED**. Flag tersebut hanya untuk recovery email dan defaultfalse. Akun legacy lokal tidak diarahkan ke Auth produksi, existing owner tidak diubah atau didaftarkan ulang. Tidak diperlukan schema migration tambahan di atas0060 yang masih lokal; applied SQL history dipertahankan.

## Konsekuensi dan batas recovery

Email yang diisi salah atau milik orang lain dapat terdaftar. Invitation adalah bearer capability: siapa yang menerima link privat dapat claim, bukan bukti bahwa identitas yang diisi cocok dengan orang yang dimaksud admin.

App menolak recovery start/admin-send/verify/complete untuk identity tanpa `emailOwnershipConfirmed:true`, termasuk attempt lama. User tersebut diminta menghubungi pengelola; tidak ada operator backdoor/reset baru yang dibuat dalam perubahan ini.

**Pembatasan app tidak mematikan recovery langsung Supabase.** Karena provider secara teknis menganggap email confirmed, pemilik inbox tersebut berpotensi memulihkan password melalui endpoint provider bila mail/recovery provider diaktifkan. Sebelum mengaktifkan SMTP/recovery upstream, kebijakan gateway/provider dan risiko ini harus ditinjau; `AUTH_SELF_SERVICE_ENABLED=false` bukan bukti endpoint provider diblokir. Tidak ada pengubahan gateway/SMTP/env atau janji ownership terverifikasi dalam pekerjaan lokal ini.

## Verifikasi lokal

- Fullsuite **1351tests/163files lulus**; TypeScript strict dan whole-project ESLint errorgate lulus. Production build SESSION_SECRET='' DASHBOARD_PASSWORD='' AUTH_PROVIDER=legacy berhasil; warning existing broadlocaldata tracing db/index.ts:41 dan Vite ESM/native tetap ada.
- Provider mock memverifikasi technical confirmation/provenance dan tidak ada panggilan mail. In-memory PGlite mencakup completed langsung dengan operation ownershipfalse, pending tanpa grant selama providerI/O, Staff Viewer/Creatorportalonly, claim concurrency/replay/expiry, revoke/archive selama remote, knownUUID setelah wrongproof dan recovery unverified ditolak. Verified owner recovery compatibility tetap diuji.
- HTTP tests menjaga Origin/body strict/cookie/no-store, caller roleoverride ditolak, raw invitationsecret tidak pada JSONstatus, tidak auto-issue login cookie, pendingstatus tidak menjadi OTP.
- Browser Affiliate-QC menggunakan originalcomponents + mocked API: fragment dibuang/StrictMode satu exchange, blank4fields tanpa claim, submitsekali langsung selesai/Username tampil/password kosong, tidak ada OTP/sendmail requests, admin dapat membuat link ketika recovery nonaktif. Semua tab ditutup, fixtureSIGTERM. Screenshot capture timeout; bukan visual screenshot pass atau bukti provider nyata.

Tidak ada akun/email provider sungguhan dibuat, env/secrets diubah, data produksi disentuh, commit/push/deploy dilakukan. Real-provider invitation acceptance dan deployment membutuhkan tindakan/otorisasi terpisah.
