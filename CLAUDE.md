# CLAUDE.md — Affiliate LivouGroup

Dashboard untuk mengoperasikan kampanye **affiliate Threads** bersama **Hermes agent** (Nous Research). User mengelola library Content (single photo, carousel, reel) + link affiliate Shopee, lalu agent menyebarkan komentar berisi foto + link ke postingan Threads yang ramai, dan dashboard memantau hasil sebaran + hunting postingan viral.

## Identitas

- **Nama website:** Affiliate LivouGroup
- **Repo GitHub:** `gnoisnuhcnaj/affiliate` (private), remote `origin` = `https://github.com/gnoisnuhcnaj/affiliate.git` (branch `main`)
- **Bahasa:** UI copy Bahasa Indonesia; code & comments English
- **Produksi:** live di `https://affiliate.livougroup.com` (VPS via openship)

## Stack

| Layer | Teknologi |
|---|---|
| Framework | **Next.js 16.3.8** (App Router, **root-level layout** — bukan `src/`; konvensi Next 16 = **`proxy.ts`**, bukan `middleware.ts`; Turbopack default, tanpa flag eksplisit) |
| Bahasa | TypeScript **strict**, no `any` |
| Styling/UI | Tailwind CSS + **shadcn/ui** (komponen native di `components/ui/`); toasts pakai `sonner` |
| Database | **Drizzle ORM**; lokal = **PGlite** (embedded Postgres di `data/pg`), produksi = **Postgres** dari service Supabase di openship via `DATABASE_URL`; schema di `db/schema.ts` (pgTable). Produksi sudah memakai Supabase Auth untuk owner fresh-start; password-only login/logout/login ulang dikonfirmasi user (2026-10-20). Auth+Kong menjadi dependency login dan tidak boleh dimatikan. Lifecycle refresh/recovery/SSO dan backup/restore belum seluruhnya terverifikasi; jangan mengklaim readiness menyeluruh. Realtime aplikasi memakai SSE/LISTEN-NOTIFY, bukan Supabase Realtime. Lihat `docs/deploy-openship.md` dan `docs/supabase-auth-readiness.md` |
| Storage foto | **Object storage S3-compatible** (bucket `affiliate-product`; saat ini Cloudflare R2, siap pindah MinIO/openship) via `@aws-sdk/client-s3`; **tidak ada fallback disk** |
| Package manager | **pnpm** |
| Testing | **Vitest** (`pnpm test`) |
| Agent eksternal | Hermes agent (Nous Research) via REST API + browser automation |

## Perintah

```bash
pnpm install        # install deps
pnpm dev            # dev server (port 3000; Turbopack default di Next 16)
pnpm build          # build produksi
pnpm start          # start build produksi
pnpm test           # jalankan semua test (Vitest)
pnpm lint           # eslint
pnpm db:generate    # generate migration Drizzle (setelah ubah db/schema.ts)
pnpm agent:mock     # simulasi satu siklus agent (butuh pnpm dev berjalan)
pnpm seed:demo      # isi dummy data 🧪 via API (butuh pnpm dev berjalan); tambah `-- --env prod` untuk target produksi
pnpm staff:create   # legacy-only (ditolak pada mode Supabase): --name --username --password --role [--member <id>] [--env prod]; dev server harus MATI untuk PGlite lokal
```

## Konvensi & Pola Penting

- **Alias import:** `@/*` → root project (bukan `src/`).
- **Database access:** semua konsumen pakai `const db = await getDb()` dari `@/db` (async karena ada auto-migrate saat start). Jangan pakai `import { db }` value.
- **Auto-migrate:** migration Drizzle jalan otomatis saat app start untuk kedua driver (PGlite lokal & Postgres produksi). Tidak perlu `db:migrate` manual.
- **Query baris tunggal:** pakai pola `(await db.select()...)[0]`, BUKAN `.get()` (`.get()` khusus SQLite dan sudah dihapus saat migrasi Postgres).
- **Effective affiliate link (Link Efektif):** link yang diposting selalu di-resolve LIVE dari registry produk saat dibutuhkan — link affiliate terdaftar menang, fallback ke Link Produk Langsung. Helper: `lib/products.ts#effectiveProductLinks` (tampilan/registry) dan `lib/api-tasks.ts#currentProductLinks` (payload task, per ADR-0003). Jangan baca kolom snapshot `content_products.*Link` langsung untuk menentukan link posting.
- **Foto di object storage:** DB menyimpan full object key. Upload baru memakai helper `lib/media-object-key.ts`: `contents/<kode>/<kode>_<slot-awal>_<unique>.<ext>` (foto/video campur), `products/<id>/<id>_<slot-awal>_<unique>.<ext>`, `staging/<operasi>/<unique>.<ext>`, `agent/screenshots/<unique>.<ext>`, dan snapshot frame diskusi `discussion/frames/<sha256>.<ext>` (ADR-0090; hanya dibaca lewat route diskusi terotorisasi, bukan `/photos`). Key flat legacy tetap didukung tanpa pemindahan massal. Reorder tidak rename objek. Reservasi kode monotonic dan ledger promosi ada di `lib/media-registration.ts`; gap nomor dibolehkan. Staging bukan Content sampai commit, hasil uncertain tidak boleh dihapus/retry secara buta. Upload/baca/hapus lewat `lib/r2.ts` (`uploadPhoto`/`getPhoto`/`deletePhoto`/`photoPublicUrl`) — client S3 generik, provider ditentukan env `S3_*` (R2/MinIO/S3 lain). Route catch-all `/photos/[...key]` dan `/videos/[...key]` mendukung nested/flat; foto **proxy bytes dari storage lewat app** (bukan redirect ke URL publik) karena domain provider tidak stabil dari jaringan Indonesia; response di-cache immutable 1 tahun di browser. Tanpa env storage lengkap, upload menolak (503). Baca foto/video **object-storage-only** juga di development: folder `photos/`/`S3_ENABLED` tidak menjadi fallback. Private read/HEAD tidak memerlukan S3_PUBLIC_URL, tetapi payload agent/upload configuration tetap memerlukannya. Audit admin read-only `/api/storage/media-audit` memakai DB SELECT + S3 HEAD dengan pagination; lihat `docs/deploy-openship.md` dan `docs/media-storage-audit-2026-10-09.md` untuk cakupan/batas verifikasi.
- **Komponen UI: REUI UTAMA, shadcn fallback.** Ini aturan keras — JANGAN buat komponen custom sendiri untuk apa pun yang sudah tersedia di ReUI atau shadcn.
  - **Skill + MCP ReUI SUDAH terpasang** — skill global di `~/.claude/skills/reui` (v `fe6742e29c`), MCP server `reui`, registry `@reui` terdaftar di `components.json` (style `radix-nova`). Jangan install ulang, langsung pakai.
  - **Langkah 0 — cek yang sudah ada dulu:** `ls components/ui/` dan `ls components/reui/`. Jangan install ulang yang sudah di repo.
  - **Alur wajib ReUI:** `search` → `get_component` (baca API asli sebelum menulis props — jangan mengarang props) → `get_examples` + `get_install_command` → install → **adapt by reuse** (pakai ulang, jangan restyle/hand-roll) → `validate_usage`.
  - **Install ReUI SELALU pakai `pnpm dlx`, bukan `npx`** (sesuai preferensi tooling repo):
    - Komponen: `pnpm dlx shadcn@latest add @reui/<nama-komponen> --yes`
    - Contoh: `pnpm dlx shadcn@latest add @reui/c-<nama>-<nomor> --yes` (mis. `@reui/c-accordion-6`)
  - **Overwrite = BAHAYA.** Installer ReUI kerap menawari menimpa primitif shadcn yang sudah ada (`button.tsx`, `accordion.tsx`, `badge.tsx`). Menjawab "yes" akan MENIMPA versi project dengan versi registry. Selalu jawab **no** — jalankan `yes n | pnpm dlx shadcn@latest add @reui/<item> --yes` supaya non-interaktif dan aman. Contoh yang sudah dipakai di project ini: `@reui/stepper`, `@reui/icon-tile`, `@reui/c-carousel-9`, `@reui/c-accordion-6`.
  - **Install contoh ReUI bisa menyentuh `app/globals.css`** (menambah token warna: success, info, warning, invert). Perubahan itu additive dan aman, tapi SELALU cek `git diff app/globals.css` setelah install — itu file tema global.
  - Item premium (blocks, Motion Icons) butuh `REUI_LICENSE_KEY` di `.env.local` — **belum diset** di project ini, jadi pakai yang gratis: 22 komponen ReUI + semua contoh `c-*`.
  - Selalu cek dulu: `ls components/ui/` untuk komponen yang sudah ada; `pnpm dlx shadcn@latest add <name>` untuk menambah yang belum ada.
  - Yang native di **`components/ui/`** (38 file, per 2026-10-09): accordion, alert-dialog, avatar, badge, breadcrumb, button, calendar, card, carousel, chart, checkbox, combobox, command, dialog, drawer, dropdown-menu, field, input, input-group, label, popover, progress, resizable, scroll-area, select, separator, sheet, sidebar (resmi dengan SidebarProvider/SidebarInset di layout), skeleton, sonner, spinner, switch, table, tabs, textarea, toggle, toggle-group, tooltip. (Date picker: Popover + Calendar mode range + numberOfMonths 2, persis contoh resmi DatePickerWithRange; date-fns locale `id`; filter Auto Comment (`/auto-comment`) pakai param `from`/`to`.)
  - Shell app mengikuti block shadcn `dashboard-01` + `sidebar-07` (spacing container query di `app/(app)/layout.tsx`; nav di `NAV_GROUPS` `components/app-sidebar.tsx`). Sidebar **selalu collapsed** dan tidak bisa dibuka (`open={false}`; trigger & Cmd/Ctrl+B sengaja dihapus) — jangan "perbaiki" rail yang dimatikan itu.
  - **Struktur route:** `app/layout.tsx` hanya memuat yang diperlukan semua halaman (dokumen, font, tema, toast, tooltip). Cangkang dashboard — **sidebar saja** (tanpa site header; toggle tema & Keluar ada di footer sidebar, judul halaman redundan, trigger tak ada yang bisa di-toggle — penghapusan bar itu disengaja) — ada di **`app/(app)/layout.tsx`**, dan semua halaman dashboard berada di dalam group itu. **`/login` sengaja di luar** group supaya tampil sebagai halaman penuh, bukan kotak login di dalam navigasi yang belum bisa dipakainya. Halaman baru yang butuh sidebar → taruh di `app/(app)/`; yang tidak (login, error) → di luar.
  - **Identitas user:** `useCurrentUser()` (`hooks/use-current-user.ts`) menyimpan cache di tingkat modul dan dibaca lewat `useSyncExternalStore`, sehingga beberapa pemanggil (sidebar memanggil 2×, panel tim 1×) berbagi **satu** permintaan. Snapshot harus **referensi stabil** — mengembalikan objek baru dari `getServerSnapshot()` memicu error React "should be cached to avoid an infinite loop". Login/logout wajib memanggil `clearCurrentUserCache()`.
  - **Gaya panel (ADR-0095):** kartu ala Pengaturan iOS sudah ada di primitif `components/ui/` + `components/settings-form.css`. `FieldGroup` di dalam Dialog/Sheet/Drawer otomatis menjadi kartu; pakai `DialogHeader` + `DialogFooter`, jangan tambah padding/`max-h`/tombol tutup sendiri. `settings-form` = aktifkan di luar overlay, `settings-plain` = matikan, `settings-value` = nilai berisi beberapa kontrol. `settings-required` pada `Field` wajib = teks kosongnya biru (ADR-0108).
  - Konfirmasi/destruktif → **AlertDialog** (jangan pernah `window.confirm()`).
  - Navigasi → komponen `Sidebar` resmi (bukan aside custom).
  - Yang sudah ada dari ReUI di project ini — **komponen** di `components/reui/`: `alert.tsx`, `badge.tsx`, `icon-tile.tsx`, `stepper.tsx`, plus direktori **`data-grid/`** (DataGrid + table/virtual/pagination/column-header/column-filter/column-visibility/DnD — dipakai 5 tabel produksi: `postings-table`, `account-registry-panel`, `products-list`, `unggahan-panel`, `content-table-view`). **Contoh** di `components/examples/` (21 file): `c-accordion-1`, `c-accordion-6`, `c-alert-11`, `c-badge-14`, `c-badge-15`, `c-badge-16`, `c-badge-17`, `c-button-44`, `c-calendar-26`, `c-card-13`, `c-card-14`, `c-carousel-9`, `c-combobox-12`, `c-data-grid-18`, `c-data-grid-27`, `c-dropdown-menu-3`, `c-icon-tile-8`, `c-scroll-area-1`, `c-spinner-9`, `c-stepper-13`, `c-tabs-2`. Cek isi kedua folder sebelum install ulang.
  - Pengecualian yang diizinkan (tidak ada padanan shadcn/ReUI): (a) wrapper `<button>` untuk kartu foto interaktif di `content-grid.tsx`, (b) drag & drop reorder pakai Motion `Reorder` (bukan HTML5 drag events) di `product-photo-strip.tsx`, (c) `<input type="file">` tersembunyi yang di-trigger shadcn Button, (d) editor komentar `contenteditable` di `comment-composer.tsx` — karena link affiliate harus **terkunci di dalam satu kotak** yang bisa diketik, dan tidak ada komponen shadcn/ReUI yang mendukung teks bercampang dengan elemen non-hapus di satu kontrol (Textarea hanya memegang teks murni, jadi link di dalamnya bisa terhapus seperti huruf biasa).
  - Kalau review menemukan elemen HTML mentah selain pengecualian di atas, ganti dengan komponen shadcn atau ReUI.
- **Logo platform: pakai logo merek ASLI, bukan ikon generik Lucide.** Untuk TikTok, Facebook, Shopee, dan Threads, logo resmi tersimpan di `public/platform/` dan dipakai lewat helper `platformLogo()` di `lib/platform-logo.ts`. Jangan ganti dengan ikon Lucide (`Share2`, `Store`, dll) — ikon generik tidak merepresentasikan merek dan sudah pernah dipakai sebagai placeholder. Helper mengembalikan logo untuk platform yang dikenal dan `null` untuk yang tidak, jadi pemanggil wajib punya fallback.
  - File: `public/platform/{tiktok,facebook,shopee,threads}.png` — aset statis, di-commit ke repo (bukan object storage, karena ini aset UI bukan konten).
  - Saat render di komponen, pakai `next/image` bung dalam wadah berukuran tetap; untuk `IconTile`/`Badge` cukup `<img>` kecil dengan `alt=""` (dekoratif) bila logo sudah ditemani label teks.
- **Validasi form:** tombol submit tidak boleh disabled karena field belum lengkap — biarkan klik, set flag `attempted`, lalu tampilkan `FieldError` (komponen shadcn `Field` dengan `data-invalid` + `aria-invalid` di kontrol) di setiap field yang kurang. Tombol hanya disabled saat request in-flight (`saving`). Pola rujukan: `new-product-dialog.tsx`, `content-upload-sheet.tsx`.
- **Auth dashboard (ADR-0010/0054):** onboarding baru invitation-only — company owner+app admin membagikan link, penerima mengisi First Name/Last Name wajib, email dan password sendiri lalu langsung aktif tanpa OTP; email tetap ownership-unverified. Username otomatis unik/stabil dari nama, login satu field Username atau Email. Staff default Viewer; role/page diubah kemudian melalui Team. Creator portal terpisah tanpa staff grant. DateJoin server WIB, tidak tampil di dialog. Undangan hanya butuh konfigurasi Supabase siap, bukan SMTP; `AUTH_SELF_SERVICE_ENABLED` defaultfalse hanya recoveryemail. App recovery menolak ownershipfalse; flag app bukan pembatas endpoint provider upstream. Bukan public signup. `pnpm staff:create` legacy-only; human tanpa login/agent tetap untuk operasional.
  - Konvensi route: **GET** pakai `requireAuth()` (session + principal fresh dari DB; migrated juga cek app grant); **mutasi** pakai `requireRole('editor')` atau `requireRole('admin')` (ditambah role fresh, rank berjenjang). Agent/mcp/photos/videos/docs punya gate `AGENT_API_KEY`/publik masing-masing.
  - **Supabase Auth dan identitas lintas aplikasi (ADR-0047–0051):** private schema `iam`, satu identity staff perusahaan dengan grant per-app, portal Creator realm terpisah. Produksi fresh-start owner sudah login memakai Supabase; `AUTH_PROVIDER=legacy` tetap default kompatibilitas lokal. Mapping pending/uncertain/provisioned menutup credential/cookie legacy tanpa fallback. Runtime `lib/auth/runtime.ts`: opaque cookie hash + token encrypted server-side, CAS refresh dan username/password tanpa autentikator wajib (ADR-0050). Proxy opaque hanya routing hint; server route/layout/API/SSE wajib fresh gate. Alur Login Auth/migrasi existing-owner dihapus. ADR-0053 mengganti admin-input credential ADR-0051 dengan undangan dan pemulihan email terverifikasi; ADR-0057 kemudian mengizinkan bantuan password akun existing melalui dialog Reset password dari menu Aksi Staff/Creator: hanya company owner+app admin, aksi Simpan password terpisah, exact enrolled UUID, tanpa SMTP/email proof, bukan self-reset owner. Password6–256karakter tidak disimpan/logged dan reset memutus sesi lama. Onboarding tetap undangan, bukan admin-filled account creation. Link hanya sekali claim/expiry/revocable, password/token tidak masuk log/storage/URL query, provisioningproof exactUUID+operation+email+invitationprovenance sebelum grant, bukan bukti ownership email. ADR-0054 menggantikan signup OTP pada ADR-0053; localownershipfalse tetap walaupun providertechnicalconfirmation true. Edit profil bukan reset password; CLI staff legacy ditolak pada mode Supabase. Fresh `/setup` dan pemulihan reservasi awal memakai token operator. Jangan matikan Auth/Kong atau menghapus IAM marker/history. Refresh expiry nyata, recovery, backup/restore dan SSO aplikasi kedua belum diklaim teruji; lihat `docs/supabase-auth-readiness.md`.
  - Role TIDAK pernah disimpan di token — selalu dibaca dari DB per-request; demosi/arsip member langsung efektif.
  - Secret session memakai `SESSION_SECRET` nonempty, fallback `DASHBOARD_PASSWORD` nonempty; resolver bersama di `lib/session-config.ts`. Tanpa keduanya: development terbuka dengan warning, **produksi fail-closed** (API/proxy 503; page gate menolak). Token tidak pernah ditandatangani dengan secret kosong.
  - Verifikasi token ada di 2 tempat yang wajib sinkron: `lib/dashboard-auth.ts` (node:crypto) & `proxy.ts` (WebCrypto) — ubah satu, ubah dua-duanya.
  - **Admin pertama:** mode Supabase memakai `/setup` → `POST /api/setup/owner`, token `AUTH_OWNER_BOOTSTRAP_TOKEN`, dan hanya bekerja pada registry human/IAM kosong (ADR-0049). Owner produksi sudah dibuat; jangan setup/reset ulang. `/api/setup/bootstrap-admin` dengan `BOOTSTRAP_ADMIN_TOKEN` hanya untuk mode legacy dan 404 pada mode Supabase. `staff:create` juga legacy-only; database produksi internal tidak dibuka dari laptop.
- **Env:** lihat `.env.example`. Kunci: `AGENT_API_KEY`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL`, `SESSION_SECRET` (login dashboard; fallback `DASHBOARD_PASSWORD`), `POSTNIFY_API_KEY` (opsional; `POSTNIFY_AUTH_SERVER` untuk device-grant), `CREDENTIALS_SECRET` (enkripsi password/API-key tersimpan — hilang = data tak bisa dibaca), `BOOTSTRAP_ADMIN_TOKEN`, dan opsional `DATABASE_URL` (produksi). Storage `lib/r2.ts` hanya memakai nama native OpenShip, tanpa alias credential lama/AWS. `S3_FORCE_PATH_STYLE` menerima true/false (default false); `S3_PUBLIC_URL` tetap env terpisah dari connector. Sebelum deploy perubahan ini, pastikan connector native produksi sudah disiapkan; jangan hapus env produksi atau menjalankan Test & connect tanpa otorisasi tindakan tersebut.
- **`.env` tidak di-commit** (git-ignored). Env runtime produksi diatur melalui dashboard openship; isi file env di laptop bukan bukti konfigurasi VPS. Pisahkan bucket dev/produksi sesuai `docs/deploy-openship.md`. Perubahan `CREDENTIALS_SECRET` harus disertai rencana migrasi kredensial tersimpan — mengganti nilainya saja membuat ciphertext lama tidak dapat dibaca.
- **Dokumentasi API/tools itu WAJIB dan selalu sinkron dengan kode.** Setiap kali ada perubahan pada API agent (`app/api/agent/`) atau tools MCP (`lib/mcp-tools.ts`), perbarui dokumentasi antarmuka yang terdampak:
  - **Endpoint REST baru/berubah:** sinkronkan `docs/openapi.json` (OpenAPI 3.1 — single source of truth REST) dan tabel REST di `docs/hermes-agent-brief.md`. Halaman Documentation (`app/(app)/docs`, render langsung dari spec) ikut berubah otomatis.
  - **Tool MCP baru/berubah:** sinkronkan implementasi `lib/mcp-tools.ts` dan tabel MCP di brief. Nama dan transport boleh berbeda dari REST: REST `uploadFailureScreenshot` memakai multipart, MCP `attachFailureScreenshot` memakai base64.
  - **Endpoint yang dinonaktifkan/diganti** dengan yang lebih efektif: hapus/ubah definisinya di spec, dan catat alasan penggantian (plus tanggal) di ADR (`docs/adr/`) — jangan biarkan docs menggantung ke endpoint yang sudah tidak ada.
  - Prinsip: `docs/openapi.json` harus selalu mencerminkan kondisi endpoint yang benar-benar live; kalau keduanya tidak sinkron, perbaiki docs dulu sebelum lanjut. Tool MCP (`listContentPhotos`, `getTrackerSummary`) yang hanya ada di MCP tidak wajib masuk spec REST — asimetri itu memang disengaja, cukup didokumentasikan di tabel MCP brief.

## Penamaan Creator Space

Fitur memakai Creator Space, akun/orang/kiriman memakai Creator; Freelance hanya status kerja. Modul aktif memakai `creator-space-*` dan `creator-portal-*`. API client canonical `/api/creator-space/{submissions,review,profiles,auth,brands,events}`; `/api/creators` tetap registry orang. Route legacy, cookie/token, SQL physical names dan receipt identity dipertahankan kompatibel sesuai ADR-0061; jangan global-replace string legacy tersebut atau mengubah migration historis.

## Struktur Data Inti

- `products` — registry produk brand (brand, name, photoFilename, shopeeLink wajib, tiktokLink opsional/nullable, picName, createdAt). Dedupe case-insensitive brand+name via `ilike` di API (bukan unique index DB). Sumber link affiliate untuk integrasi Gallery di masa depan.
- `contents` — item aset library halaman /Content (dulu `photos`): `jenis` single_photo/carousel/reel, `filename` = R2 key (reel: `''`, videonya di `video_filename`). **Jenis DITURUNKAN dari media saat upload** — 1 foto → single_photo, 1 video → reel, >1 media → carousel (boleh campur foto+video); tidak ada lagi field pilihan jenis (ADR-0013). Daftar produk per Content di `content_products` (snapshot saat link, position 1 = Produk Utama) — detail semantik di ADR-0001 & ADR-0008.
- `app_settings` — pengaturan aplikasi key-value. Kunci `caption_template` = template caption global agent (placeholder `{produk}` & `{link}`), diedit dari halaman /Content (ADR-0012).
- `accounts` — registry akun TUNGGAL (ADR-0009): akun agent Threads untuk komentar, akun sosmed unggahan (tiktok/shopee/instagram/facebook), dan Akun Affiliate pemilik link. Kolom kunci: `platform`, `username`, `handledBy` ('agent' | 'human'), `dailyLimit` (null = bukan akun komentar), `status`, `archivedAt` (soft delete).
- `hunts` — postingan viral hasil hunting agent (postUrl unique, status new/used/skipped).
- `hunt_metrics` — snapshot metrik per hunt (likes/replies/reposts/quotes).
- `tasks` — tugas posting untuk agent: satu Content ke satu hunt (`contentId` nullable, `huntId` unique, accountId, status pending/assigned/done/failed). `contentId` NULL hanya pada baris warisan sebelum penghapusan koleksi — tidak pernah di-assign (ADR-0012).
- `postings` — riwayat komentar yang berhasil disebarkan (taskId unique). Content-nya ditelusuri lewat `postings.task_id → tasks.content_id → contents.content_code`.
- `activity_log` — jejak komunikasi agent.

## Logika Bisnis Penting

- **Task langsung ke Content (ADR-0012):** koleksi (`collections`/`collection_contents`) sudah dihapus total. Satu task = satu Content. Yang eligible hanya `single_photo` dan `carousel` (`POSTABLE_JENIS` di `lib/task-generation.ts`) — **reel difilter** karena agent belum bisa komentar video. `generateTasks` round-robin atas Content eligible yang punya minimal satu produk.
- **Task assignment:** hanya task dengan Content eligible + hunt `new` yang di-assign; akun dipilih yang masih punya sisa `dailyLimit` hari ini. Ada **stale recovery**: task `assigned` >1 jam kembali `pending`.
- **Payload agent:** `photos[]` berisi `{url, affiliateLink, tiktokAffiliateLink, productName, brand}` — `single_photo` = 1 foto, `carousel` = cover (`contents.filename`) lalu slide 2..N. Slide ke-N memakai produk ke-N; slide berlebih jatuh ke Produk Utama, jadi tiap foto selalu ber-link. Field top-level `affiliateLink` = link Produk Utama (untuk `{link}` di caption); `caption` = template global dengan `{produk}`/`{link}` tersubstitusi, `captionTemplate` = template mentah. Kontrak kunci tidak berubah — agent tidak perlu diubah.
- **Hapus Content** menghapus task yang menunjuknya (cascade) + objek storage, dan ditolak bila masih dirujuk unggahan (RESTRICT).

### Pipeline Publikasi (Automate Tools / Postnify / Auto Schedule)

Ada **pipeline kedua yang paralel** dengan alur komentar-agent di atas — jangan sampai terlewat. Detail semantik ada di `CONTEXT.md` dan ADR-0021/0022/0035/0036/0037.

- **Automate Tools** = layanan pihak ketiga untuk menerbitkan konten (PostNify dan Buffer). **Bukan route tersendiri** — panel `components/automate-tools-panel.tsx` hidup di dalam halaman `/accounts` (`account-registry-panel.tsx:312`). Kunci API disimpan terenkripsi di DB (via `CREDENTIALS_SECRET`); baris DB menang atas env `POSTNIFY_API_KEY`.
- **Buffer (ADR-0038):** personal API key lewat `AutomateToolApiKeyDialog` → admin inspect organisasi → pilih eksplisit → server revalidate + key terenkripsi. GraphQL adapter `lib/automate-tools/buffer.ts`; multi-koneksi berlabel organization.name di `buffer_connections` (ADR-0040, migration0044); `engine_scope:buffer`/key legacy dimaterialisasi idempotent ke buffer-legacy. Accounts/stages/Unggahan pin bufferConnectionId; tidak fallback ke koneksi lain. Arsip melarang publish baru tetapi mempertahankan key/history; rotasi owner/org sama saja. `dispatchQueueMain` memilih provider Akun, bukan default; stage pin provider/channel/organisasi sebelum network, reconciliation legacy null = PostNify. Buffer Threads/Facebook Pages dijadwalkan dengan `customScheduled` + `dueAt`, public R2 attachment; balasan bundled saat create Threads tersedia (ADR-0039), bukan komentar otomatis ke post lama. Auto Post membuka kalender per Akun tujuan, wajib tanggal/jam WIB masa depan tanpa shareNow (ADR-0064); kalender hanya jadwal aplikasi, bukan jadwal eksternal Buffer. Jadwal bukan waktu terbit dan bukan bukti Unggahan. Sync metrik Buffer menyimpan snapshot lewat Uploaded (migration0043). Page identity memakai native ID/link yang dikonfirmasi operator, bukan nama tampilan sebagai username. Migration0041 additive; tidak rename legacy postnify_*.
- **Workspace** (`components/workspace*.tsx`, ADR-0028) = tampilan tiga panel yang menggantikan halaman `/auto-schedule` lama: kiri = daftar library + status per platform, tengah = satu Content, kanan = rincian + aksi. Dibuka dari galeri, bukan route.
- **Unggahan** = hasil publikasi satu Content ke satu platform oleh satu Akun (bukan Posting; itu komentar agent). Satu Content × satu platform = **satu** Unggahan (ADR-0034), dijamin unique index migration 0040. Create/update + relasi produk/cart atomic; konflik unik dipetakan ke `UnggahanDuplicateError`. Migration menolak duplicate existing tanpa menghapusnya: preflight + backup sebelum deploy. Koreksi memperbarui baris yang sama. Hasil manual dicatat oleh `recordManualStage` di `lib/publication-manual.ts`; publikasi otomatis memakai alur dispatch/reconcile.
- **Auto Schedule / Antrean Auto Schedule** (`app/api/auto-schedule/*`, `lib/publication-*.ts`) = pekerjaan publikasi per Content/platform. Akun Konten menghubungkan username lintas platform. Unggahan TikTok tidak menjadi prasyarat platform lain; kandidat memakai `contents.accountUsername`, dengan metadata TikTok opsional. `buildAllCandidates` membaca relasi batch, dan Workspace memakai `ensureStagesForRows` untuk legacy stages (query tidak per-row). Metadata provider client-safe ada di `lib/automate-tools/metadata.ts`; credential resolver/server factories tidak boleh masuk client graph. Threads satu langkah: Buffer mengirim root + balasan bersama, snapshot menyimpan teks balasan, completion memerlukan readback thread terverifikasi (ADR-0039); histori comment legacy tidak dihapus/dianggap terkirim. Facebook tetap Postingan Utama + Komentar Sendiri manual; Shopee hanya Postingan Utama dengan Keranjang Produk sebagai prasyarat keras, bukan tahap kedua.
- **Akses halaman (ADR-0011):** registry halaman yang boleh dibaca ada di **`lib/pages.ts`** (`PAGE_GROUPS`, `ALL_PAGE_KEYS`) dan gate server di **`lib/page-access.ts`** (`requirePageAccess`). Nav (`NAV_GROUPS`) di `components/app-sidebar.tsx` mengambil label grup dari `PAGE_GROUPS`, dan item "Documentation" hard-coded di sidebar — mengubah nav berarti menyentuh **dua** file (`lib/pages.ts` + `app-sidebar.tsx`).

## Dokumentasi

- `CONTEXT.md` — glosarium domain (sumber kebenaran istilah)
- `docs/adr/` — Architecture Decision Records; gunakan nomor berikutnya setelah memeriksa daftar berkas agar tidak bertabrakan.
- `docs/openapi.json` — OpenAPI 3.1 spec API agent (single source of truth definisi tools; wajib di-update setiap tambah/ubah/nonaktifkan endpoint)
- `docs/deploy-openship.md` — panduan deploy ke VPS via openship
- `docs/hermes-agent-brief.md` — instruksi untuk Hermes agent (serahkan ke agent beserta base URL + AGENT_API_KEY; bagian "Referensi API" berisi tabel tools REST **dan** tabel MCP)

## Workflow

- Selalu baca file yang ada sebelum edit; cek struktur dengan `ls`/`find` dulu, jangan asumsi.
- Commit boleh dilakukan langsung tanpa konfirmasi; **push tetap manual setelah diminta**. Konfirmasi sebelum operasi destruktif (hapus, force push, reset).
- Kalau ada beberapa opsi, jelaskan trade-off.

## Git & Deployment Workflow

- **Model:** clone permanen di laptop (tidak dihapus/di-clone ulang). Sinkronisasi via `git pull` (sebelum kerja) dan `git push` (setelah commit). Tidak pakai worktree. Agent memakai checkout aktif tanpa parameter isolation; hook `.claude/settings.json` → `scripts/check-agent-boundary.mjs` otomatis menghapus key isolation dari input Agent/Task sebelum eksekusi, tanpa memberi izin tambahan. Tidak perlu pengingat chat pada sesi baru.
- **Push:** manual, dilakukan setelah user minta. Kredensial GitHub sudah tersimpan di macOS Keychain (credential helper `osxkeychain`) — tidak perlu token lagi.
- **Remote:** `origin` = `https://github.com/gnoisnuhcnaj/affiliate.git` (private, branch `main`).
- **Deploy:** target = VPS via openship. VPS mengambil kode dari GitHub (`git pull`), laptop adalah tempat development. Lihat `docs/deploy-openship.md`.
- **Jangan pernah menaruh token/secret di URL remote atau di file yang ter-commit.**

## Storage Lokal Dev

`.env` lokal pakai storage **asli S3-compatible** (bukan mock). Tanpa env `S3_*` lengkap, semua upload ditolak 503 ("Object storage belum dikonfigurasi di server"). Foto contoh tersedia via `pnpm seed:demo` (butuh dev server + env storage).

## Status Saat Ini

- Semua fitur inti MVP + galeri storage + produk-gallery-revamp (tiket 01–07 di `.scratch/`) selesai & teruji.
- Data lokal ada di PGlite (`data/pg`); produksi = Postgres fresh + storage R2.
- Repo sudah di-push ke `gnoisnuhcnaj/affiliate` (private).
- **Sudah live di produksi**: VPS via openship, URL `https://affiliate.livougroup.com` (lihat `docs/deploy-openship.md`).
- **⚠️ Koreksi (2026-08-31) atas catatan lama:** temuan 2026-08-15 yang menyebut `pub-*.r2.dev` "diblokir jaringan Indonesia" itu **keliru**. Yang benar: sertifikat TLS domain `*.r2.dev` **kedaluwarsa** — terdeteksi lewat `curl` yang gagal dengan `SSL certificate problem: certificate has expired` (bukan koneksi ditolak; TCP-nya tersambung normal). Karena sertifikat itu dikelola Cloudflare, ia tidak bisa diperpanjang sendiri.
  - Dampak sebenarnya: **aplikasi tidak terdampak** (foto diproxy lewat `/photos/[filename]`), tetapi **Hermes agent terdampak** — payload task membawa URL `S3_PUBLIC_URL`, jadi agent gagal mengunduh foto.
  - Solusi: **aktifkan Custom Domain pada bucket R2** lewat Cloudflare, lalu isi `S3_PUBLIC_URL` dengan domain itu. **Tidak perlu pindah ke MinIO** — R2 tetap dipakai, kode sudah S3-generik.

## Catatan Penting: PGlite Rentan Corrupt

PGlite (database lokal di `data/pg`) bisa corrupt jika:
- Ada **lebih dari satu proses** yang membuka `data/pg` bersamaan (misal 2 dev server)
- Dev server dimatikan paksa (kill -9) saat sedang write

Gejala: app error 500, log `RuntimeError: Aborted()` / `Aborted()`, PGlite tidak bisa dibuka.

**Aturan:** hanya SATU proses yang boleh membuka `data/pg`; matikan dev server dengan graceful (Ctrl+C, bukan kill -9).

### Guard otomatis (sejak 2026-08-30)

Dua lapis pelindung, masing-masing menutupi celaka yang berbeda:

- **Dua instance dalam satu proses** → `globalThis` singleton pemegang *promise* di `db/index.ts`
  (Next 16 dev bisa mengevaluasi modul di lebih dari satu runtime: RSC vs route handler).
- **Dua proses** → `lib/db-lock.ts`: lock advisory di `data/pg/.pglite.lock` berisi PID pemegang.
  Proses kedua **ditolak dengan pesan yang menyebut PID & tujuan pemegang**, bukan ikut membuka.
  Lock basi (pemilik mati) dideteksi lewat `isPidAlive` — termasuk penanganan zombie, supaya
  restart cepat setelah kill tidak ikut terblokir.

Keduanya gagal-aman di jalur yang benar: kalau lock tertolak, `createDb()` melempar error
dan PGlite tidak pernah dibuka.

Catatan: korupsi yang sudah terjadi **tidak bisa dicegah mundur** oleh guard — guard hanya
mencegah kejadian berikutnya.

### Pemulihan

1. **Reset bersih (utama):** pindahkan `data/pg` → `data/pg.corrupt-<tanggal>` (jangan
   dihapus), lalu start dev server — auto-migrate membuat ulang skema kosong. Data lokal
   hilang, produksi tidak tersentuh.
2. `pnpm tsx scripts/restore-from-sqlite-backup.ts` — **hati-hati**: backup `data/app.db`
   berisi snapshot lama. Periksa isinya dulu; kalau backup lebih tua dari skema sekarang
   (atau masih memuat tabel yang sudah dihapus seperti `collections`/`photos`), restore justru
   membuat keadaan lebih buruk daripada reset bersih.

⚠️ **Backup otomatis belum terpasang** (`crontab` kosong) meski
`scripts/setup-backup-cron.sh` & `scripts/backup-postgres.sh` sudah ada. Detail forensik 13 korupsi dalam 8 hari: `.scratch/dev-stale-render/pglite-corruption-forensik.md`.
Folder `data/pg.corrupt-*` adalah salinan database untuk pemulihan/forensik, bukan cache regenerable. Periksa isinya dan minta konfirmasi sebelum menghapusnya.

## Agent skills

### Issue tracker

Tiket & spec disimpan sebagai file markdown di `.scratch/<feature>/`. Lihat `docs/agents/issue-tracker.md`.

### Triage labels

Lima label triage default (nama label = nama peran). Lihat `docs/agents/triage-labels.md`.

### Domain docs

Single-context: glosarium domain di `CONTEXT.md` (root) + keputusan arsitektur di `docs/adr/` — keduanya sudah ada. Saat membahas istilah domain atau membuat keputusan, pakai & rawat file ini sesuai `docs/agents/domain.md` (skill `/domain-modeling` yang membuatnya secara lazy saat istilah/keputusan disepakati).

### Pipeline skill mattpocock (alur develop fitur)

Saat `/grill-me` atau `/grill-me-with-docs` (nama plugin: `/mattpocock-skills:grill-me`, `/mattpocock-skills:grill-with-docs`) dipanggil, **lanjutkan otomatis seluruh rantai** sampai selesai tanpa menunggu instruksi tambahan:

1. **Grill** — interview sampai keputusan desain terkunci (design tree).
2. **`/to-spec`** — sintesis hasil grill menjadi spec, simpan ke issue tracker lokal (`.scratch/<feature>/`).
3. **`/to-tickets`** — pecah spec jadi tiket tracer-bullet (vertical slice + blocking edges).
4. **`/implement`** — implementasi tiket. Skill ini otomatis menjalankan **`/tdd`** (test-first di seams yang disepakati) dan **`/code-review`** di akhir sebelum commit.

Catatan:
- Commit di ujung `/implement` dilakukan langsung sesuai aturan repo (push tetap manual setelah diminta).
- Kalau rantai terhenti di tengah (error/keputusan menggantung), lanjutkan dari titik itu — ulangi dari langkah terakhir, bukan dari awal.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
