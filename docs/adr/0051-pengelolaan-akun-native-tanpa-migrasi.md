# Pengelolaan akun native tanpa alur migrasi

Tanggal: 2026-10-20
Status: diterima; implementasi dan verifikasi lokal selesai; kode di-commit efb2e54 pada branch cleanup/auth-native-accounts, belum di-push/deploy
Menggantikan: workflow migrasi per-orang dan bootstrap existing-owner pada ADR-0048/0049, bukan model IAM/session atau fresh setup

Update keputusan: ADR-0053 menggantikan pengisian nama/email/password oleh admin dengan invitation-only dan pemulihan email oleh pengguna. Bukti verifikasi di bawah tetap checkpoint historis, bukan bukti alur invitation. Penghapusan migrasi, no-legacy-fallback dan pemisahan authority tetap berlaku.

## Konteks

User memilih fresh start seluruh data Affiliate, bukan migrasi akun lama. Reset terarah telah selesai; owner Supabase baru berhasil didaftarkan dan password-only login, logout/protected-page redirect serta login ulang sudah dikonfirmasi. Dua referenced media lama juga sudah dihapus dengan pemeriksaan HEAD. Tombol **Login Auth** dan backend migrasi tidak lagi relevan.

Form Staff/Creator sebelumnya masih membuat local password hash, sedangkan provisioning/reset Supabase berada di dialog migrasi. Menghapus dialog saja memutus pengelolaan akun. Fungsi akun aktif dipindahkan ke form normal sebelum endpoint standalone dihapus.

## Keputusan

- Hapus dialog Login Auth dan endpoint GET/POST `/api/team/auth`, `/api/team/auth/bootstrap`, helper `bootstrapCompanyOwner` serta proof `owner_bootstrap_requested`. Jangan hapus IAM schema, applied SQL migration history, enrollment marker, opaque sessions atau legacy/MFA compatibility.
- Akun Supabase baru dibuat melalui form Staff/Creator: username, email nyata, password12–256karakter dan konfirmasi kontrol email. Server memilih issuer/company/app/realm/actor; company owner sekaligus app admin diperlukan untuk provisioning/reset. Admin biasa tetap dapat mengelola profil sesuai gate existing. Tidak ada public signup, alias email buatan atau adopsi akun berdasarkan nama/email.
- Local principal dan IAM identity/mapping/operation/audit direservasi dalam satu transaction sebelum remote create. Password pengguna tidak di-hash lokal: Staff NULL, Creator memakai marker non-hash yang selalu ditolak verifier karena kolomnya NOT NULL. Tidak perlu schema migration. Non-provisioned IAM menutup akses tanpa menyalahgunakan status arsip bisnis sebagai lifecycle provisioning.
- Remote request berada di luar transaction. UUID hasil valid disimpan sebelum finalisasi lokal. Hasil ambigu tetap pending/uncertain, tidak di-create ulang, dihapus sebagai compensation atau dibersihkan markernya. Status berasal dari server dan tetap terlihat saat form dibuka ulang.
- Human tanpa login dan agent tetap dapat dibuat tanpa Auth identity. Pemberian login pada human yang benar-benar belum punya credential memakai `/api/team/[id]/login`, bukan konversi credential legacy. CLI legacy `staff:create` ditolak pada mode Supabase sebelum membuka database.
- Simpan profil dan reset password adalah operasi berbeda. Reset memakai `/api/team/[id]/password` atau `/api/freelancers/[id]/password` dan reuse reset revision/session invalidation. Self-reset owner tetap memerlukan prosedur recovery terpisah. Username enrolled read-only; local credential PATCH tidak boleh menjadi jalan samping pada mode Supabase.
- Fresh `/setup` dengan token operator tetap hanya untuk registry kosong. `/api/setup/auth-reconcile` mempertahankan exact fresh-owner proof; `/api/team/auth/reconcile` mempertahankan company-owner authority. Recovery memerlukan explicit remote UUID, operation metadata yang ditulis server, email dan scope cocok; tidak menerbitkan session dan tidak menghidupkan akun yang diarsipkan setelah reservasi.
- Legacy provider tetap tersedia untuk kompatibilitas. Enrollment marker dalam state apa pun memblokir local password/cookie, termasuk saat provider diubah kembali; binary pre-IAM bukan rollback aman.

## Batas dan verifikasi

Implementasi ini hanya mengubah kode lokal, tidak mereset akun/data, menyentuh VPS, mengirim email, mengubah env/key/infrastruktur atau melakukan push. Tests memakai PGlite in-memory dan mock provider. Browser QC memakai komponen asli dengan API fixture di Affiliate-QC; hasil fixture bukan bukti provisioning/reset Auth nyata.

TypeScript strict dan ESLint error gate lulus setelah route typegen menghapus referensi generated route lama. Review akhir menambahkan recheck principal saat reconciliation dan menghapus helper migrasi yang hanya dipakai test. **Final fullsuite1309tests/157files lulus**, production build dengan SESSION_SECRET='' DASHBOARD_PASSWORD='' AUTH_PROVIDER=legacy berhasil. Warning existing broad local data tracing di db/index.ts:41 dan Vite config ESM/native masih ada; bukan zero-warning build. `git diff --check` dan scanner literal credential pada38file perubahan lulus tanpa mencetak secret. Tidak ada schema/applied SQL migration atau dependency/lockfile yang berubah.

Browser QC Affiliate-QC menggunakan komponen asli dan API palsu: tidak ada tombol migrasi, blank form memunculkan FieldError tanpa POST, create Staff/Creator masing-masing mengirim satu request, mapped profile PATCH tidak membawa username/password, reset terpisah hanya mengirim password, human tanpa credential dapat diberi login lalu editor ditutup, non-owner tidak mendapat provisioning/reset, uncertain create tetap satu POST setelah close/reopen. Password dikosongkan sesudah request. Screenshot lokal berhasil diambil dan dibaca; fixture tidak memuat font shell Next sehingga bukan bukti kesetaraan visual keseluruhan dashboard. Semua tab QC ditutup dan fixture dihentikan SIGTERM. Login owner production yang sudah dikonfirmasi tidak membuktikan refresh expiry, reset/recovery owner, SMTP delivery, backup/restore, least-privilege IAM PostgreSQL atau SSO aplikasi kedua. Semua itu tetap batas verifikasi tersendiri.
