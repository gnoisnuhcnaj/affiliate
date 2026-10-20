# Setup admin Supabase pada instalasi kosong

Tanggal: 2026-10-19
Status: diterima; implementasi lokal, reset/deploy/pendaftaran nyata belum dilakukan
Terkait: ADR-0010, ADR-0047, ADR-0048

Update 2026-10-20: reset tepat19baris/11tabel dan dua media yang disetujui sudah selesai; owner native berhasil didaftarkan dan login/logout/login ulang dikonfirmasi user. Jangan menjalankan ulang reset atau setup. MFA wajib pada checkpoint di bawah digantikan ADR-0050. ADR-0051 menghapus bootstrap existing-owner/migrasi, tetapi mempertahankan fresh setup dan recovery proof pada keputusan ini.

## Konteks

User memilih memulai seluruh data Affiliate dari nol dan mendaftarkan admin baru langsung ke Supabase, bukan memigrasikan login lama. Inventori read-only dari terminal VPS menunjukkan19baris pada11tabel aplikasi, seluruh IAM kosong dan auth.users0. Pemilihan scope bukan konfirmasi perintah penghapusan; backup initial instance sebelumnya diwaive user. Jangan menghapus data sampai target konkret disetujui.

Bootstrap owner pada Team membutuhkan staff admin existing; menghapus staff dahulu akan memutus jalur tersebut. Endpoint legacy bootstrap membuat hash lokal dan bukan solusi untuk pendaftaran native Supabase.

## Keputusan

Tambahkan `/setup` di luar shell dashboard dan `POST /api/setup/owner` yang dikunci `AUTH_OWNER_BOOTSTRAP_TOKEN`, Origin aplikasi yang tepat, bounded JSON dan constant-time token comparison. Token dikirim lewat header, bukan URL/HTML/log. Public signup Supabase tetap disabled. Tidak ada self-registration untuk staff umum.

Sebelum reservasi, route memvalidasi session secret, encryption secret dan konfigurasi runtime Supabase/admin key. Setup awal hanya tersedia bila tidak ada human staff maupun registry lokal IAM (organization/application/identity/mapping/operation/membership/grant). Ini **inisialisasi registry kosong**, bukan onboarding app kedua ke registry perusahaan bersama atau cara mengambil alih organisasi existing.

Transaksi mengambil advisory lock dan table locks untuk empty check+reservation. Dibuat staff admin inactive dengan passwordHashNULL serta pending identity, explicit mapping, operation dan audit. Tidak ada password/hash legacy disimpan. Panggilan remote dilakukan setelah transaksi selesai; response UUID valid disimpan sebelum finalisasi. Setelah sukses, identity provisioned, membershipowner dan applicationgrant dibuat, staff baru diaktifkan atomically.

Pada timeout/hasil ambigu, reservasi tetap inactive/uncertain, bukan retry create/delete/adopt email. Form memblokir submit ulang sesudah request ambigu dan menampilkan operationId/staffId untuk pemulihan. Rekonsiliasi endpoint operator existing menerima fresh-owner inactive hanya dengan auditfresh_owner_requested, localpasswordNULL, username/identity/actor binding, belum ada owner dan remote UUID+server-written operationmetadata+email yang cocok. Tidak menerbitkan session normal. Kegagalan create pasti belum punya automatic reservation-release; operator harus memeriksa, bukan menghapus marker ad hoc.

Setelah pendaftaran berhasil, user menuju `/login`, memakai username/password baru lalu MFA admin yang sudah ada. Setup tidak mengeluarkan HMAC/opaque app cookie. Halaman/route ditutup setelah reservasi ada, termasuk uncertain; key tidak disimpan di browser storage. Legacy `/api/setup/bootstrap-admin` ditutup jika AUTH_PROVIDER=supabase; modelegacy existing tetap kompatibel.

`/setup` memiliki pengecualian proxy **exact path**, tidak seluruh prefix. `connection()` dipanggil sebelum pemeriksaan DB/env pada page sehingga auth tidak dievaluasi saat build. Login menampilkan tautan setup hanya bila status initialsetupavailable. Halaman status hanya coarse available/closed/unavailable, tanpa email/count/secret.

## Reset adalah tindakan terpisah

Deploy patch setup **sebelum** menghapus staff. Inventori ulang table allowlist, count, FK external dan referenced media; lakukan maintenance targeted agar tidak ada write/agent saat reset. Konfirmasi final diperlukan untuk listtabel dan objectstorage spesifik. Jangan wipe Supabase volume, sharedauth/IAM, semua public schema dengan glob, bucket keseluruhan atau migration journal. IAM/Auth kosong tidak perlu dihapus; shared Auth harus tetap aman untuk aplikasi lain. Jangan mengganti signing/encryption keys atau membuka signup.

DB reset dan media deletion tidak atomic; simpan daftar referencedkeys terlebih dahulu. Status app kosong belum berarti seluruh bucket kosong. Konfirmasi user untuk reset metadata tidak otomatis mengizinkan menghapus orphan/shared objects.

## Verifikasi dan batas

Tests in-memoryPGlite/mockedprovider menguji freshsuccess/passwordHashNULL/inactiveuntilsuccess, existingregistryrefusal, concurrentreservation, uncertainty/reconciliation proof dan routeoperator/config/Origin gates. UI fixture dengan komponen asli memverifikasi6fieldinvalid tanpa request, submitsekali/headeroperator, redirectlogin, secretclearing serta uncertainretryblocked. Navigasi Next di fixture memakai shim, bukan runtimeE2E. Semua tab Affiliate-QC ditutup, fixture dihentikan SIGTERM; screenshot visual tidak diverifikasi pada slice ini.

Tidak ada schema migration, reset data, realAuthuser, mail, productionenvchange atau deploy dilakukan oleh implementasi lokal. Real newowner login+MFA+logout/login harus diverifikasi setelah deploy dan reset yang disetujui; tests mocks bukan bukti productionready.
