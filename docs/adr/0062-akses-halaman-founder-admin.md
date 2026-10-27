# Akses halaman Founder/Admin

Tanggal: 2026-10-27
Status: diterima; implementasi dan verifikasi rollout mengikuti catatan release

## Context

Peran global dan daftar halaman lama tidak dapat mewakili satu anggota yang boleh mengedit Content tetapi hanya membaca Account. Pengaturan izin perlu terpisah dari profil.

## Keputusan

- Level akun yang ditampilkan hanya **Founder** dan **Admin**. Founder berasal dari kepemilikan perusahaan IAM yang diverifikasi server, bukan label atau `role=admin` saja. Founder terlindungi dan selalu memiliki akses penuh.
- Semua halaman dashboard, termasuk Overview dan Documentation, mempunyai izin **Hide / View / Edit / Manage**. Hide menolak halaman dan API; View membaca; Edit menambah/mengubah; Manage juga menghapus/mengarsipkan serta pengaturan modul. Level lebih tinggi tidak menciptakan aksi yang tidak tersedia pada halaman read-only.
- Hanya Founder mengubah akses melalui menu Team → Aksi → Akses. Manage Team tidak memberikan hak mengubah izin atau mengangkat Founder. Edit Anggota tidak mengirim role/izin; endpoint profil menolak upaya tersebut.
- Dialog memakai pill `@beui/tabs` yang sudah tersedia, terpisah dari primitive tabs shadcn. Simpan memvalidasi matrix lengkap, minimal satu halaman terlihat, serta revisi untuk menolak penimpaan perubahan konkuren.
- Akun undangan baru ditampilkan sebagai Admin dengan View pada Overview, Content, Brand Product; halaman lain Hide. Alur undangan lama yang sedang berjalan tetap memerlukan provenance yang benar.
- Kolom JSONB izin bersifat additive. Null memakai fallback lama: Admin lama Manage seluruh halaman, Editor lama Edit halaman yang sebelumnya diizinkan kecuali Team/Account View; Viewer lama View sesuai izin sebelumnya. Eligibility Creator Space lama tetap dipertahankan. Map eksplisit mengalahkan role lama; key yang tidak dicantumkan berarti Hide.
- Layout memeriksa autentikasi saja; tiap halaman memeriksa izin. Login dan penolakan halaman memakai halaman terlihat pertama agar Overview Hide tidak membuat redirect loop.
- UI, server page, REST dashboard, SSE/notifikasi dan ringkasan Overview memakai izin efektif yang sama. Pilihan PIC/akun/produk pada workflow lain memakai proyeksi minimal, bukan akses penuh ke registry tersembunyi.
- Realm Creator owner, API-key agent, dokumentasi publik agent dan IAM ownership tidak diubah. Hak link affiliate tetap syarat tambahan. Operasi kredensial/identitas yang sebelumnya membutuhkan company owner tidak boleh dilemahkan menjadi Manage biasa.

## Rollout dan verifikasi

Migrasi additive otomatis memerlukan backup/preflight produksi sebelum deploy; perubahan ini tidak memberi izin reset IAM/database atau mengubah data produksi secara manual. Verifikasi meliputi fallback, default undangan, Founder-only update, penolakan direct API, batas View/Edit/Manage, picker lintas modul dan redirect. Browser QC memakai Affiliate-QC; jangan menyatakan UI terverifikasi bila kontrol/login browser masih terblokir. Readiness refresh/recovery/SSO/backup yang belum teruji tidak berubah karena keputusan ini.
