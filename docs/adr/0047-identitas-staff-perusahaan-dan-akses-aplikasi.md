# Identitas staff perusahaan dan akses per aplikasi

Tanggal: 2026-10-18
Status: diterima untuk desain dan policy teruji dengan mocks; belum aktif pada login produksi
Terkait: ADR-0010, ADR-0011, ADR-0016, ADR-0044, ADR-0046

## Konteks

Staff perusahaan yang sama akan memakai Affiliate dan aplikasi lain seperti Konveksi. Menggandakan password/identitas pada setiap aplikasi menyulitkan pengelolaan dan offboarding. Namun, identitas bersama tidak boleh membuat admin satu aplikasi menjadi admin semua aplikasi, atau memberikan hak staff kepada freelancer.

Saat ini aplikasi masih memakai login HMAC lokal. Adapter password Supabase hanya dipakai oleh mocked tests. Gateway/Auth existing sudah tersedia, tetapi SMTP, pemulihan, session lifecycle, backup restore, dan lingkungan integrasi terisolasi belum siap/terverifikasi. Membagikan satu Supabase tidak otomatis menyediakan SSO maupun isolasi data.

## Keputusan

### Identitas, perusahaan, aplikasi dan principal lokal terpisah

Model target:

```text
Auth identity staff (satu UUID)
  -> perusahaan aktif
  -> keanggotaan staff aktif
  -> izin aplikasi eksplisit
  -> principal staff lokal aktif
  -> Peran + Akses Halaman + capability lokal
```

- Satu identitas staff perusahaan dapat ditautkan secara eksplisit ke beberapa aplikasi. Tidak membuat Auth UUID baru setiap membuka aplikasi lain.
- Identity key target adalah pasangan provider/issuer tepercaya dan subject UUID; policy persiapan mengasumsikan satu issuer Supabase yang telah diverifikasi di authentication boundary. Jangan menggabungkan subject UUID dari issuer berbeda. Username staff dan email nyata dikelola terpusat kelak; email/nama bukan kunci pencocokan otomatis atau bukti akses.
- Perusahaan memiliki ID stabil, tidak ditentukan dari domain/email request. Tidak menambahkan tenant otomatis dari input client. Satu perusahaan sekarang tidak berarti semua tabel bisnis langsung mendukung multi-tenant SaaS.
- Keanggotaan perusahaan dan izin aplikasi berbeda. Izin default ditolak; tidak ada automatic access karena JWT `authenticated`, company owner, atau email berdomain sama.
- Principal lokal dipetakan dalam konteks perusahaan + aplikasi + identity. Pertahankan `team_members.id` existing dan semua referensi PIC, review, Payment, Content, dan history. Constraint target: satu mapping per context dan satu identity untuk satu local principal; uniqueness dan FK baru akan dirancang pada fase persistent store.
- Peran Affiliate tetap admin/editor/viewer; aplikasi lain boleh memiliki model izin berbeda. Akses Halaman dan `canManageAffiliateLinks` tidak diganti oleh grant aplikasi. Global/company administration bukan bypass izin bisnis aplikasi.
- Saat diintegrasikan, request wajib melewati authentication, grant aplikasi fresh dan gate lokal. Arsip company/member/grant/principal harus menolak akses sesuai scope. Tidak cukup memasukkan seluruh izin ke JWT yang tetap berlaku setelah pencabutan. GET legacy saat ini masih signature-only pada sebagian route; jangan menjanjikan immediate revocation untuk seluruh runtime sebelum gates tersebut benar-benar dimigrasikan.

### Portal kreator bukan hak staff

Creator sebagai atribusi Content dapat berupa Staff human maupun Freelance (ADR-0044). Staff yang memiliki `creatorId` untuk atribusi tidak berubah menjadi akun portal freelancer.

Identity login portal freelancer tetap terpisah dari identity staff (Auth UUID dan email nyata berbeda), bahkan bila dioperasikan orang yang sama sesuai keputusan sebelumnya. Portal hanya mengakses data miliknya. Tidak otomatis memperoleh company staff membership atau application staff grant. Account linking/unifikasi lintas realm perlu keputusan eksplisit; jangan adopsi akun karena email/nama mirip.

### Shared identity sekarang, SSO standar setelah compatibility gate

- Shared identity: kredensial/identitas sama di beberapa aplikasi, session aplikasi masih terpisah.
- SSO: login pusat yang dapat mengautentikasi aplikasi lain tanpa mengulang password. Target memakai authorization-code + PKCE melalui IdP/OIDC yang didukung, registered client dan exact callback per aplikasi, issuer/audience validation, state/nonce dan transaksi sekali pakai.
- Gunakan session cookie host-only per aplikasi (Secure, HttpOnly, SameSite sesuai flow). Jangan membagi cookie `Domain=.example.com`, secret session, refresh token, atau membuat token handoff sendiri melalui URL/localStorage.
- Supabase OAuth Server berstatus beta pada panduan resmi yang dibaca. Dukungan self-hosted GoTrue v2.189.0 belum dibuktikan. OIDC ID token memerlukan asymmetric signing; jangan mengaktifkan fitur atau merotasi signing secret/JWT keys existing demi mengejar SSO. Jika versi target tidak memenuhi kebutuhan, pilih IdP standar yang didukung melalui keputusan lanjutan; jangan membangun authorization server sendiri.
- Pembuktian password saja belum menjadi session adapter. Lifecycle refresh/logout/revocation, global logout vs app logout, CSRF, rate limiting, MFA untuk owner/admin, recovery admin pertama, serta audit grant/revoke/reset wajib dirancang dan diuji sebelum rollout.

### Isolasi data dan kepemilikan store

Auth pusat tidak mewajibkan database bisnis bersama. Jika berbagi Postgres, gunakan boundary schema, DB roles least-privilege per aplikasi, grants dan RLS pada tabel/view yang terekspos; nama schema saja bukan pengaman. `service_role` bypass RLS tidak boleh dibagikan ke semua backend atau browser. Jangan percaya `user_metadata` untuk akses.

Sebelum aplikasi kedua tersambung, tentukan owner/administrator central identity-membership store dan satu jalur otoritatif pemberian izin. Aplikasi bisnis tidak boleh bebas memprovision superadmin atau mengubah grant aplikasi lain. Credential ORM existing yang luas tidak otomatis menjadi scoped karena policy baru ini; privilege migration dan audit exposed API terpisah diperlukan. Tidak mengganti `DATABASE_URL`, `CREDENTIALS_SECRET` atau JWT secret dalam slice ini.

## Implementasi yang termasuk saat ini

`lib/auth/application-access.ts` adalah policy server-only dengan scope company/app yang diikat di factory dari konfigurasi server. Input identity harus berasal dari authentication server yang terverifikasi, bukan body client. Resolver injected mengembalikan semua joined matches dari sumber tepercaya; nol/lebih dari satu ditolak. Belum ada resolver database persistent.

Policy mengecek state identity, realm staff, company, application, membership, grant, principal human aktif dan seluruh ID binding. Output hanya context local principal atau denied/unavailable. Tidak ada role escalation, cache otorisasi, auto-merge, network, SQL, cookie, atau legacy fallback. Exception resolver disanitasi. Resolver produksi kelak harus memakai bounded query/deadline dan menjamin snapshot fresh; policy murni tidak membatalkan pekerjaan database yang macet.

Mock tests membuktikan same identity dua app dengan principal lokal berbeda, penolakan akses tanpa grant, isolasi portal creator, pencabutan pada lookup berikutnya, scope mismatch, duplicate, serta failure tertutup. Policy belum dipasang ke route apa pun sehingga belum melindungi runtime aplikasi.

## Tahapan lanjutan dan batas

1. Tentukan central store ownership, app registry, unique constraints dan explicit backfill mappings; jangan mengganti ID bisnis/menebak email.
2. Siapkan additive migrations dan admin provisioning dengan pending/provisioned/uncertain/failed; timeout tidak mengizinkan blind adoption/deletion remote identity.
3. Uji auth/session dan SSO compatibility pada lingkungan terpisah dengan keys/data sendiri. Jangan pakai produksi sebagai fixture; jangan jalankan stack kedua tanpa pengukuran kapasitas.
4. Verifikasi dua aplikasi: izin berbeda, cross-company deny, app revoke/global revoke, wrong issuer/audience, reset/logout/refresh, Creator ownership dan recovery.
5. Backup termasuk schema Auth, restore rehearsal dan rollback tanpa resurrecting revoked credentials; rollout opt-in atas persetujuan target konkret.

ADR ini memperluas arah desain ADR-0010 (login lokal) dan ADR-0016 (Postgres-only) tanpa menyatakan keduanya sudah diganti pada runtime. ADR-0011/0044/0046 tetap berlaku. Tidak ada schema/session/proxy change, UI baru, SSO aktif, provisioning atau deploy pada slice ini.

## Referensi

- https://auth0.com/docs/manage-users/organizations/organizations-overview
- https://supabase.com/docs/guides/auth/oauth-server/getting-started
- https://supabase.com/docs/guides/auth/oauth-server
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
