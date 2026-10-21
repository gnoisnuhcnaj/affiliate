# Undangan akun dan login email

Tanggal: 2026-10-20
Status: diterima; implementasi dan verifikasi lokal selesai pada2026-10-21, belum di-commit/push/deploy atau diaktifkan
Menggantikan: pengisian identitas/email/password oleh admin dan normal privileged password reset pada ADR-0051; bukan fresh-owner setup, pemisahan realm atau kebijakan password-only ADR-0050

Update2026-10-21: **ADR-0054 menggantikan kewajiban OTP/verifikasi email saat onboarding.** Link admin kini mengaktifkan akun langsung tanpa SMTP; email tetap belum ownership-verified. Flag self-service hanya recovery, bukan gate undangan. Bagian verifikasi email di bawah adalah checkpoint historis, bukan instruksi aktif atau bukti ownership untuk direct-invite accounts.

## Konteks

User menetapkan admin cukup membagikan tautan undangan. Penerima wajib mengisi First Name, Last Name, email nyata serta password sendiri. Username otomatis berasal dari nama lengkap tanpa spasi dan login menerima Username atau Email dalam satu field. Staff mulai Viewer; peran/akses diatur kemudian melalui Team. Creator tetap portal-only. Tanggal bergabung otomatis di server dan tidak ditampilkan pada New/Edit.

Owner produksi yang sudah bekerja dan akun legacy lokal tidak dimigrasikan, didaftarkan ulang atau direset. SMTP terakhir belum terverifikasi dan sempat memakai noop mail; kode lokal tidak membuktikan email dapat dikirim.

## Keputusan

- Invitation-only, public Supabase signup tetap disabled. Company owner yang juga admin aplikasi dapat membuat link ber-realm Staff atau Creator; penerima tidak menentukan company/app/role/grant. Peran Viewer memakai batas baca yang sudah ada, bukan berarti semua halaman ditolak. Creator tidak memperoleh staff grant.
- Link acak kuat disimpan hash-only, berlaku24jam, sekali claim dan dapat dicabut. Raw link hanya ditampilkan saat dibuat untuk disalin manual. Karena admin belum menentukan email penerima, link merupakan bearer capability: siapa pun yang mendapatkannya dapat mencoba mengklaim. Admin harus membagikannya privat, bukan mempostingnya publik.
- Token link berada di fragment, bukan query/path yang masuk access logs; browser membuang fragment setelah menukarnya menjadi cookie HttpOnly berumur pendek. GET/prefetch tidak consume invitation. Halaman no-store/no-referrer/noindex; tidak ada token/password/provider session dalam storage, telemetry atau log.
- Claim eksplisit mereservasi invitation, Username unik dan principal/IAM secara transactional. Nama depan/belakang tersimpan terstruktur; display name gabungan menjaga konsumen PIC/Content tetap bekerja. Nama existing tidak dipecah berdasarkan tebakan. Username stabil walau nama diedit, lowercase tanpa spasi/karakter terlarang, collision suffix tetap dalam batas3–20karakter. Nama Unicode asli disimpan utuh; fallback handle aman tidak menjadi email buatan.
- Pending principal tidak selectable dan tidak mendapat sesi/grant aplikasi. Staff tanpa local hash, Creator menggunakan non-hash sentinel sesuai schema existing. Tanggal registrasi baru ditentukan server melalui helper WIB `businessDateToday`; tanggal lama dipertahankan.
- Provider user dibuat dengan `email_confirm:false` dan operation metadata server. `createUser` tidak mengirim email; `auth.resend(type:signup)` mengirim verifikasi melalui GoTrue SMTP. Verifikasi code dilakukan server via `verifyOtp`, lalu privileged inspection memeriksa exact UUID, email, operationId dan email confirmation timestamp. Session provider tidak dikirim ke browser. Tidak mengadopsi existing user berdasarkan email, menebak email dari nama atau mempercayai checkbox sebagai bukti kontrol email.
- Finalisasi CAS memeriksa invitation/claim belum expired/revoked, inviter masih authorized dan reservation/principal belum berubah. Setelah proof, aktifkan Staff Viewer/member/app grant atau Creator portal-only, lalu arahkan login biasa. Uncertain remotecreate tetap blocked dan memerlukan exact-proof recovery; jangan retry create, menghapus marker atau remote compensation.
- Login tetap satu field `Username atau Email` + password. Resolver diikat issuer/company/app/realm. Alias email/Username berbagi bucket rate-limit identity, error tetap generic. Existing local legacy login Username tetap tersedia tanpa menghubungkan local dev ke Auth produksi.
- Admin tidak mengisi password baru pengguna. Aksi pemulihan mengirim email provider; pengguna memasukkan code dan password baru. Recovery memiliki capability/attempt sekali pakai, verified remote subject, expiry pendek dan encrypted server-side proof; perubahan password memajukan central revision/mencabut app sessions. Recovery tidak membuat membership/grant atau mengubah role. Owner dapat memulihkan diri melalui bukti email, bukan privileged self-reset dari sesi yang sedang dipakai.
- Fitur self-service gate defaultfalse (`AUTH_SELF_SERVICE_ENABLED`) sampai konfigurasi dan penerimaan SMTP/provider disetujui operator. Flag hanya readiness acknowledgement, bukan bukti delivery. Tidak menambah mailer aplikasi atau mengaktifkan public signup sebagai jalan pintas. Local legacy mode menjelaskan invitation unavailable.

## Rollout dan batas

Implementasi dan tests lokal memakai provider mock dan PGlite in-memory; tidak mengirim email sungguhan, membuat real Auth account, mengubah env/VPS, menghapus data/volume atau melakukan push. Migration baru additive dan private IAM tidak exposed kepada browser roles. Applied migration history tidak diubah; existing owner tetap menggunakan identity/password yang sama.

Sebelum pengaktifan nyata: uji isolated GoTruev2.189-compatible create-unconfirmed → resend → OTP → confirmed lookup dengan publicsignup tetap disabled, SMTP delivery/template OTP, recovery/code TTL, cookies/proxy dan invite revoke/expiry. Jangan menyebut email delivered hanya karena API menerima request. Deployment dan pengubahan env produksi memerlukan persetujuan terpisah.

## Referensi

- https://raw.githubusercontent.com/supabase/auth/v2.189.0/internal/api/admin.go
- https://raw.githubusercontent.com/supabase/auth/v2.189.0/internal/api/resend.go
- https://raw.githubusercontent.com/supabase/auth/v2.189.0/internal/api/mail.go
- https://supabase.com/docs/reference/javascript/auth-admin-generatelink

## Verifikasi lokal

Checkpoint akhir2026-10-21: **1349tests/163files lulus**, production build dengan SESSION_SECRET='' DASHBOARD_PASSWORD='' AUTH_PROVIDER=legacy berhasil; warning existing broad data tracing db/index.ts:41 dan Vite config ESM/native tetap ada. Setelah itu penambahan pengisian nama/tanggal WIB pada atribusi Staff diuji ulang11tests invitation lulus; TypeScript strict dan whole-project ESLint errorgate lulus. Drizzle migration check lulus, schema/snapshot/journal0060 additive diperiksa dan private-table privileges dicabut dari PUBLIC/anon/authenticated/service_role. Tidak ada dependency/lockfile diubah. Credential literal scanner82file lulus tanpa mencetak secret; `git diff --check` lulus.

Tests mencakup claim concurrency/expiry, exact claimant cookie, revoke sebelum verifikasi dan arsip akun pending yang sudah inactive, proof UUID/email/operation, tidak ada grant sebelum verifiedemail, Staff Viewer/Creatorportal, recovery abandonedproof tanpa lockout, timeoutmutation failclosed dan recovery baru, Username/email satu bucket, profileedit tanpa Username/date rewrite, owner/freshsetup compatibility. Ini bukan bukti provider/email nyata.

Browser fixture komponen asli dengan API palsu: StrictMode delayed exchange hanya1POST/1statusread dan fragment dibuang,4fieldblank menolak claim, missinglastname/invalidemail tidak mengirim, claimsekali membersihkanpassword, codeverify menampilkanUsername stabil tanpaautologin. Admincreatepayload hanya realm, linkhilang sesudahdialogtutup, revoke meminta konfirmasi. Recovery3step kode/password dan Creator first/last + email/Username readonly tanpa tanggal berhasil di DOM. Clipboard copy kemudian berhasil dengan gesture browser nyata (status Tersalin); ketika gate disabled tombol create tidak ditawarkan. Screenshot capture timeout, bukan visualpass. Seluruh tab Affiliate-QC ditutup dan fixtureSIGTERM. Provider mail delivery, template/OTP dan isolated GoTrue acceptance tetap belum dilakukan. Jangan menganggap checkpoint ADR-0051 sebagai bukti alur invitation baru.
