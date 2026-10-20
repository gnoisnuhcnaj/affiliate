# Login password tanpa autentikator wajib

Tanggal: 2026-10-20
Status: diterima; di-deploy, login/logout/login ulang nyata dikonfirmasi user pada 2026-10-20
Menggantikan: kewajiban MFA admin pada ADR-0048/0049, bukan pemisahan identity/authorization

## Konteks

Pendaftaran owner Supabase sudah dilaporkan berhasil. Login sempat gagal Origin kemudian issuer; setelah hotfix Origin dan operator mengisi GOTRUE_JWT_ISSUER, form autentikator muncul. User secara eksplisit memilih **username+password saja, tanpa autentikator**, setelah dijelaskan bahwa kebocoran password admin tidak lagi ditahan faktor kedua. Tidak ada login dashboard Supabase yang boleh dianggap terverifikasi sampai policy baru ter-deploy dan diuji user.

## Keputusan

- Semua role staff, termasuk owner/admin, login dengan username/password melalui validasi password Supabase biasa. Username di-resolve server-side ke identity/email yang dipetakan eksplisit; tidak memakai service-role untuk melewati password.
- `loginEnrolledPrincipal` tidak memanggil mfaStart/beginMfaLogin dan langsung membuat opaque app session setelah password+UUID binding+app/local access valid. `resolveStaffToken` tidak mensyaratkan AAL2 khusus admin. Rate limits, Origin/CSRF, issuer/audience/expiry checks, role/page/capabilities fresh, grant/revocation, creator owner isolation dan no-legacy-downgrade tetap berlaku.
- Route login tidak mengeluarkan challenge/cookie MFA; hanya app cookie host-only HttpOnly/Secure/SameSite. Challenge cookie lama dikosongkan saat login berhasil. Login UI tidak menampilkan setup/kode autentikator. Copy pada setup dan migration form diselaraskan.
- Tidak ada reset akun/database, perubahan password, penghapusan faktor Supabase, signing/encryption key rotation, atau public signup. Akun yang sudah didaftarkan tetap digunakan.
- Infrastruktur MFA lama (SDK helpers, challenge store, route verify dan tests) dipertahankan sebagai kompatibilitas untuk challenge yang sudah ada, bukan MFA optional yang tersedia bagi user. Login baru tidak membuat challenge. Mengaktifkan MFA optional nanti membutuhkan keputusan dan UI/policy terpisah.
- Envelope session AAL1 tetap disimpan; refresh session AAL2 yang sudah ada tidak boleh diam-diam downgrade melalui provider. Tidak mengubah DB schema atau menghapus data faktor.

## Trade-off

Password unik kuat dan rate limiting tetap diperlukan, tetapi tidak menggantikan keamanan faktor kedua. Company owner/admin dengan password bocor dapat diambil alih. Keputusan user adalah menyederhanakan login sekarang; jangan menambahkan MFA wajib lagi tanpa persetujuan.

## Verifikasi

Tests database in-memory/provider mocks menguji admin AAL1 login langsung tanpa mfaStart, currentrole gate menerima sessionvalid dan menolak setelah grant dicabut. Route tests memastikan app cookie langsung, stale challenge cleared, no secret/session dalam responseJSON, rate-limit/outage tidak menerbitkan session. Existing refresh/AAL2 guards tetap diuji.

Browser fixture komponen asli: blank2invalid/noHTTP/submitenabled, validonerequest/redirectcontent/noMFAfield, invalidpasswordgenericerror/noredirect/noMFAfield. API/provider fake, bukan bukti login produksi. Seluruh tab Affiliate-QC ditutup dan fixtureSIGTERM. Update setelah rilis2e356df/53af06a: user mengonfirmasi dashboard terbuka, logout menolak halaman terlindungi dan login ulang berhasil. Dua oldmedia yang disetujui sudah dihapus dan HEAD memverifikasi tidak ada. Refresh expiry, reset/recovery, SMTP dan backup/restore tetap belum terverifikasi; bukan disimpulkan lolos dari login ini. Alur migrasi form pada checkpoint sebelumnya digantikan pengelolaan akun native ADR-0051.
