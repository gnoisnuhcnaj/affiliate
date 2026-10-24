# Password bantuan owner melalui Team

Tanggal: 2026-10-23
Status: diterima; kode di-commit6769957; validasi lokal1401tes182file dan build lulus pada2026-10-23; belum deploy/provider live verified
Menggantikan: larangan admin menetapkan password pada ADR-0053/0054 untuk bantuan akses akun existing; onboarding tetap invitation-only.

## Context
SMTP dan verifikasi email ditunda. Akun undangan langsung aktif tetapi email belum ownership-verified, sehingga recovery email tidak menyelesaikan lupa password. User memilih bantuan dari dialog Edit Staff/Creator oleh company owner yang juga admin aplikasi, bukan semua app admin.

## Keputusan
- Pembaruan UI2026-10-23: menu Aksi menampilkan Edit lalu Reset password; reset membuka dialog tersendiri, bukan bagian Edit. Field Password baru dan aksi Simpan password tidak mengubah profil. Kosong tidak mengubah password. Policy6–256karakter; password lama tidak ditampilkan atau dibaca.
- Endpoint password menerima body strict password, same-origin dan fresh admin+company-owner gate. Konfigurasi Supabase admin wajib, SMTP/AUTH_SELF_SERVICE_ENABLED tidak diperlukan. Hanya exact enrolled UUID scoped issuer/company/app/realm yang diubah; tidak create/adopt by email atau fallback legacy.
- Target aktif saja. Agent, tanpa login, archived, provisioning pending dan reset owner sendiri ditolak. Retry uncertain hanya untuk proven reset UUID. Reset claim/revision/audit dan invalidasi sesi aplikasi disimpan atomic sebelum provider; provider exception menjadi uncertain, bukan sukses. Password/token tidak masuk audit/log/URL/browser storage.
- UI hanya menampilkan capability canReset untuk owner+admin dan target eligible, termasuk email-unverified. Email tetap belum terverifikasi setelah reset; reset bukan bukti ownership. Secret dibersihkan setelah request/tutup/switch target. Profile dan password save tidak diklaim atomic bersama.

## Trade-off dan batas
Owner mengetahui password bantuan; pengiriman password kepada pengguna dilakukan privat, bukan lewat catatan profil/chat aplikasi. Self-reset owner memerlukan prosedur recovery operator terpisah. Provider bisa menolak policy lebih ketat; konfigurasi minimum nyata belum diubah. Reset Supabase dapat berdampak credential identity yang dibagi aplikasi lain; izin tidak diperluas ke semua app admin.

## Verifikasi
Provider memakai mock dan DB disposable; bukan penggantian password akun produksi. Lihat hasil test sesi dan deploy guide untuk status verifikasi. Tidak mengaktifkan SMTP/recovery email atau mengubah undangan publik.
