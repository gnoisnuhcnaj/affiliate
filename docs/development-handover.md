# Development Handover

Baseline audit: **2026-10-29**. Panduan ini untuk staff yang melanjutkan development dari GitHub, bukan bukti deploy atau kesiapan produksi menyeluruh.

## 1. Sumber kebenaran

- Repo private: `https://github.com/gnoisnuhcnaj/affiliate`.
- Branch integrasi: `main`. Baseline remote terakhir yang dikonfirmasi pada sesi handover: `c988c10`; perubahan dokumen handover belum termasuk commit tersebut.
- `CONTEXT.md`: istilah domain. Tidak ada glossary terpisah yang perlu disalin.
- `CLAUDE.md` dan `.claude/CLAUDE.md`: aturan project, keamanan data, UI dan agent.
- `docs/adr/`: keputusan dan alasan historis; periksa supersession sebelum mengikuti runbook lama.
- `docs/deploy-openship.md`: deploy, storage dan diagnosis operasional.
- `docs/supabase-auth-development.md` dan `docs/supabase-auth-readiness.md`: development Auth dan batas verifikasi produksi.
- `docs/openapi.json` dan `docs/hermes-agent-brief.md`: kontrak REST/MCP agent, bukan seluruh API internal dashboard.

## 2. Akses sebelum mulai

Owner memberi akses GitHub kepada akun staff masing-masing. Credential runtime dibagikan lewat kanal privat/password manager, **bukan commit, issue, screenshot atau URL remote**.

Staff memerlukan env development saja untuk pekerjaan biasa. Tidak perlu credential produksi untuk menjalankan dashboard lokal. Hak deploy, akses VPS/OpenShip, Auth admin dan storage produksi diberikan terpisah sesuai kebutuhan.

GitHub menyimpan source, migration, test dan dokumentasi. GitHub **tidak** menyimpan database lokal/produksi, objek media, env, atau secret enkripsi. Akun lokal di laptop owner juga tidak ikut clone.

## 3. Runtime dan setup dari clone baru

### Tooling

- Container produksi saat audit memakai `node:22-alpine` di `Dockerfile`.
- Laptop audit memakai Node `24.19.0` dan pnpm `12.11.2` melalui Corepack; ini catatan pengujian, bukan jaminan semua versi kompatibel.
- `package.json` belum mem-pin `engines` atau `packageManager`; Dockerfile masih mengaktifkan `pnpm@latest`. Pinning perlu diputuskan dan diuji sebelum menyebut setup reproducible sepenuhnya.
- Gunakan pnpm dan lockfile yang di-commit; jangan regenerasi lockfile hanya karena berpindah mesin.

```bash
git clone https://github.com/gnoisnuhcnaj/affiliate.git
cd affiliate
corepack pnpm install --frozen-lockfile
cp .env.example .env
```

Perintah `cp` di atas hanya untuk checkout baru yang **belum memiliki `.env`**. Jangan menimpa env existing.

### Env lokal

Edit `.env` sebelum menjalankan app:

| Konfigurasi | Development |
|---|---|
| `DATABASE_URL` | Kosong/tidak diset, agar memakai PGlite lokal |
| `REALTIME_DATABASE_URL` | Kosong untuk PGlite |
| `AUTH_PROVIDER` | `legacy` untuk preview dashboard lokal sederhana |
| `SESSION_SECRET` | Secret acak khusus lokal agar login Staff benar-benar aktif |
| `AGENT_API_KEY` | Nilai acak khusus development, bukan placeholder example |
| `CREDENTIALS_SECRET` | Secret development stabil untuk data kredensial terenkripsi |
| `S3_BUCKET` | `affiliate-development`, dengan credential khusus bucket development |
| `S3_*` lainnya | Isi sesuai object storage development, termasuk public URL bila upload/agent memerlukannya |

Buat nilai acak secara lokal, misalnya `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Jangan membagikan output ke repo atau log publik. Secret enkripsi tidak boleh dirotasi pada database berisi ciphertext tanpa rencana migrasi.

Tanpa storage lengkap, upload ditolak; tidak ada fallback disk. Tanpa `SESSION_SECRET`, mode lokal dapat terbuka dengan identitas sintetis—itu **bukan** pengujian login/hak akses dengan akun nyata.

Untuk invitation, IAM atau Supabase Auth, gunakan lingkungan Auth development terpisah mengikuti panduan Auth; jangan menunjuk app lokal ke Auth produksi untuk fixture test. `staff:create` ditolak dalam mode Supabase dan tidak menggantikan alur undangan.

### Akun lokal dan menjalankan app

Saat **semua proses pemakai PGlite berhenti**, buat akun sendiri:

```bash
corepack pnpm staff:create -- --env local --name "Developer" --username developer --password '<password-lokal-sendiri>' --role admin
corepack pnpm dev
```

Password harus 6–256 karakter; jangan memakai password produksi. Perintah menyimpan akun ke `data/pg`, bukan GitHub. Role admin legacy untuk lokal bukan bukti Founder IAM pada mode Supabase.

Buka URL yang dicetak terminal, lalu `/login` dan pilih Staff. Port bisa berbeda jika 3000 sudah terpakai—verifikasi project pemilik port. Hanya jalankan **satu proses** yang membuka direktori `data/pg` tersebut. Host dev server di terminal sendiri; hentikan dengan Ctrl+C, bukan kill paksa atau background task yang dapat dihentikan harness.

## 4. Verifikasi sebelum mulai mengembangkan

Dengan dev server dihentikan, jalankan:

```bash
corepack pnpm test
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm build
```

Full test/build pada clone bersih **belum dijalankan sebagai bagian audit handover ini**. Hasil focused tests dari development sebelumnya tidak menggantikan acceptance tersebut. Build tidak membuktikan env produksi benar atau fitur live berhasil.

Setelah itu jalankan dev server dan cek manual:

- Login Staff, logout, login ulang, dan penolakan hak akses yang sesuai.
- Content dan Brand Product: gallery/list, preview, tambah/edit media; upload hanya ke bucket development.
- Kolom menu tabel: header kosong, ⋮ vertikal, 48px, padding kanan 8px, tidak pinned.
- Creator Space: sesi Creator terpisah, kiriman/revisi, duplikat Drive, diskusi serta Riwayat.
- Mobile: avatar, push/reveal navigasi kanan, swipe kanan untuk menutup, scroll, dan menu akun.
- Screenshot light/dark dan layout sempit. Gesture/keyboard/safe area perlu perangkat nyata, bukan hanya emulasi desktop.

Automated browser QC project memakai task space `Affiliate-QC`, reuse dan tutup semua tab QC setelah selesai. Jangan membuat data test atau menjalankan QC mutasi pada produksi.

## 5. Batas crash, data dan reset

- Lock PGlite adalah advisory PID guard pada initializer app, bukan jaminan semua opener terblokir. Skrip langsung seperti `staff:create` harus dijalankan tanpa proses DB lain; startup serentak masih berpotensi race.
- Guard tidak memperbaiki korupsi lama. Reset bukan restore. Ikuti README dan `scripts/reset-local-db.ts`, periksa data dan dapatkan konfirmasi sebelum reset.
- `data/pg.corrupt-*` adalah salinan pemulihan/forensik, bukan cache. Jangan hapus otomatis.
- Produksi memerlukan `DATABASE_URL`; kegagalan PostgreSQL tidak fallback ke PGlite.
- Auth+Kong merupakan dependency login produksi. Jangan mematikannya untuk menghemat resource.
- Backup database, media dan secret enkripsi harus disiapkan terpisah; status backup otomatis serta kemampuan restore nyata **perlu diperiksa operator**. Tidak ada verifikasi VPS pada audit ini.

## 6. Known gaps yang diwariskan

| Area | Bukti yang ada | Yang masih perlu dilakukan |
|---|---|---|
| Mobile navigation terbaru | Component tests, TypeScript; implementasi Vaul dan page translation | QC gesture trusted dan perangkat nyata, cancel/reverse swipe, focus, dropdown dan navigasi |
| Creator Edit Review/Revise | Service/route/component tests; menu Riwayat di dev preview | End-to-end sesi Creator nyata, termasuk error duplicate dan approved lock |
| Brand Product media | Tests ownership/order/delete; inspeksi posisi tombol | QC simpan/batal/add/delete dan read-back persisten dengan data development |
| Login BEUI | Component tests dan QC visual; sukses memakai respons simulasi | Feel-check transisi dengan login nyata dan perangkat mobile |
| Produksi | Owner pernah dikonfirmasi login/logout/login ulang | Jangan anggap refresh/recovery/restore/SSO sudah diterima menyeluruh |
| Release terakhir | `main` pernah dipush sampai baseline di atas | Verifikasi deploy OpenShip, commit live dan smoke test read-only |
| Toolchain/CI | Lockfile tersedia; tidak ditemukan `.github/` saat audit | Tentukan versi Node/pnpm dan tambahkan CI setelah baseline clone bersih lolos |

Jangan mengubah label pending menjadi selesai hanya karena kode sudah di-merge.

## 7. Audit perubahan lokal yang belum masuk GitHub

Snapshot awal persiapan handover; periksa kembali `git status` sebelum commit:

- **Dokumentasi**: `CONTEXT.md`, `README.md`, `docs/deploy-openship.md` telah diperbaiki agar istilah dan batas crash sesuai kode. Panduan ini dan pointer README merupakan tambahan handover.
- **Drive error copy**: `lib/drive-media-import.ts` mengubah pesan validasi umum menjadi "belum dapat diverifikasi". Perubahan sudah ada sebelum pekerjaan sesi ini; review/test dahulu, jangan disamakan dengan duplicate check yang sudah di-merge.
- **Agent boundary**: `.claude/settings.json`, `scripts/check-agent-boundary.mjs`, `tests/agent-boundary.test.ts`, dan perubahan existing `CLAUDE.md` menormalkan parameter isolation. Review sebagai satu kelompok; test memastikan tidak memberi permission tambahan. Bukan dependency runtime dashboard.
- **Untracked `.scratch/`**: skrip rename/backend cleanup, auth reset, dan fixture QC. Belum direview seluruh isinya untuk publikasi. **Jangan mass-add atau mengeksekusi**. Ekstrak keputusan/pekerjaan tersisa ke docs/tiket bila perlu; source eksperimen tidak otomatis menjadi deliverable staff.
- `data/`, `.env*`, `.next/`, `node_modules/`, dan media lokal bukan isi release. Jangan memasukkannya paksa ke Git.

Pada 2026-10-29, focused tests `tests/agent-boundary.test.ts` dan `tests/drive-media-import.test.ts` lulus (14 test); `git diff --check` lulus dan referensi file pada panduan ini diperiksa. Tidak ada `.env`, `.env.production`, atau `data/pg` yang terlacak Git pada pemeriksaan tersebut. Full test/build dari clone bersih belum dilakukan.

Dokumentasi ini tidak menyatakan seluruh perubahan lokal sudah siap commit, dan tidak menilai semua skrip `.scratch/` aman dijalankan.

## 8. Git, hook dan release

Staff memakai clone permanen masing-masing; tidak perlu worktree. Mulai perubahan dari branch fitur setelah sinkronisasi yang aman. Jangan pull/rebase menimpa draft lokal. Review melalui PR sebelum merge ke `main`.

Pre-commit checker source berada di `.git-hooks/pre-commit.ts`, tetapi hook aktif di `.git/hooks/pre-commit` adalah file lokal Git dan **tidak ikut clone**. Staff perlu mengaktifkannya secara eksplisit setelah membaca checker, atau tim menambahkan installer hook yang direview. Jangan menganggap safety hook sudah berjalan pada laptop baru.

Push ke `main` dapat memicu deploy OpenShip; anggap sebagai tindakan release, bukan sekadar backup. Sebelum perubahan skema: review migration, backup dan preflight sesuai panduan deploy. Jangan mengubah/hapus migration historis.

Penutupan handover dilakukan setelah:

1. Perubahan lokal yang akan diwariskan sudah direview dan dipisah dari eksperimen/secret.
2. Dokumen dan kode yang disetujui sudah di-commit/push, serta URL/commit handover dicatat.
3. Staff membuktikan setup clone baru dengan env development sendiri.
4. Owner memverifikasi akses repo, credential privat, backup dan status deploy secara terpisah.
5. Tag baseline dibuat bila diminta; tag tidak menggantikan daftar known gaps.

Tidak ada tag, push tambahan, atau perubahan produksi yang dilakukan hanya karena panduan ini dibuat.
