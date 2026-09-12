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
| Framework | **Next.js 15** (App Router, **root-level layout** — bukan `src/`), Turbopack |
| Bahasa | TypeScript **strict**, no `any` |
| Styling/UI | Tailwind CSS + **shadcn/ui** (komponen native di `components/ui/`); toasts pakai `sonner` |
| Database | **Drizzle ORM**; lokal = **PGlite** (embedded Postgres di `data/pg`), produksi = **Postgres** dari service Supabase di openship via `DATABASE_URL`; schema di `db/schema.ts` (pgTable). **Hanya Postgres-nya yang dipakai** — 9 service Supabase lain (studio, realtime, storage, auth, kong…) menganggur dan aman dimatikan. Aplikasi tidak memakai SDK Supabase sama sekali, jadi pindah penyedia = ganti `DATABASE_URL` saja. Realtime multi-staff (3-5 orang) ditunda — lihat `docs/deploy-openship.md` |
| Storage foto | **Object storage S3-compatible** (bucket `affiliate-product`; saat ini Cloudflare R2, siap pindah MinIO/openship) via `@aws-sdk/client-s3`; **tidak ada fallback disk** |
| Package manager | **pnpm** |
| Testing | **Vitest** (`pnpm test`) |
| Agent eksternal | Hermes agent (Nous Research) via REST API + browser automation |

## Perintah

```bash
pnpm install        # install deps
pnpm dev            # dev server (port 3000, Turbopack)
pnpm build          # build produksi
pnpm start          # start build produksi
pnpm test           # jalankan semua test (Vitest)
pnpm lint           # eslint
pnpm db:generate    # generate migration Drizzle (setelah ubah db/schema.ts)
pnpm agent:mock     # simulasi satu siklus agent (butuh pnpm dev berjalan)
pnpm seed:demo      # isi dummy data 🧪 via API (butuh pnpm dev berjalan); tambah `-- --env prod` untuk target produksi
pnpm staff:create   # buat anggota tim + login (ADR-0010): --name --username --password --role [--member <id>] [--env prod]; dev server harus MATI kalau target lokal (PGlite single-process)
```

## Konvensi & Pola Penting

- **Alias import:** `@/*` → root project (bukan `src/`).
- **Database access:** semua konsumen pakai `const db = await getDb()` dari `@/db` (async karena ada auto-migrate saat start). Jangan pakai `import { db }` value.
- **Auto-migrate:** migration Drizzle jalan otomatis saat app start untuk kedua driver (PGlite lokal & Postgres produksi). Tidak perlu `db:migrate` manual.
- **Query baris tunggal:** pakai pola `(await db.select()...)[0]`, BUKAN `.get()` (`.get()` khusus SQLite dan sudah dihapus saat migrasi Postgres).
- **Effective affiliate link (Link Efektif):** link yang diposting selalu di-resolve LIVE dari registry produk saat dibutuhkan — link affiliate terdaftar menang, fallback ke Link Produk Langsung. Helper: `lib/products.ts#effectiveProductLinks` (tampilan/registry) dan `lib/api-tasks.ts#currentProductLinks` (payload task, per ADR-0003). Jangan baca kolom snapshot `content_products.*Link` langsung untuk menentukan link posting.
- **Foto di object storage:** object key = kolom `contents.filename`, dibuat helper `lib/photos.ts` (nama file dipertahankan): konten = `affiliate_content_<photo|video>_<YYYYMMDD-WIB>_<nanoid>.<ext>`, brand product = `affiliate_brandproduct_<brand>_<nama>_<YYYYMMDD>_<nanoid>.<ext>` — flat tanpa `/`; `_` hanya pemisah antar-field, spasi dalam satu nilai jadi `-` (mis. `Serum-Glowing`). Screenshot agent tetap `screenshot-*`. Upload/baca/hapus lewat `lib/r2.ts` (`uploadPhoto`/`getPhoto`/`deletePhoto`/`photoPublicUrl`) — client S3 generik, provider ditentukan env `S3_*` (R2/MinIO/S3 lain). Route `/photos/[filename]` **proxy bytes dari storage lewat app** (bukan redirect ke URL publik) karena domain provider tidak stabil dari jaringan Indonesia; response di-cache immutable 1 tahun di browser. Tanpa env storage lengkap, upload menolak (503).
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
  - Yang native di project ini (per 2026-08-16): button, card, dialog, alert-dialog, input, input-group, textarea, label, select, table, badge, progress, tabs, scroll-area, separator, sonner, sidebar (resmi dengan SidebarProvider/SidebarInset di layout), sheet, skeleton, tooltip, command, popover, field, avatar, breadcrumb, chart, checkbox, dropdown-menu, drawer, toggle, toggle-group, calendar (date picker: Popover + Calendar mode range + numberOfMonths 2, persis contoh resmi DatePickerWithRange; date-fns locale `id`; filter Auto Comment (`/auto-comment`) pakai param `from`/`to`).
  - Shell app mengikuti block shadcn `dashboard-01` + `sidebar-07` (spacing container query di `app/(app)/layout.tsx`; nav di `NAV_GROUPS` `components/app-sidebar.tsx`).
  - **Struktur route:** `app/layout.tsx` hanya memuat yang diperlukan semua halaman (dokumen, font, tema, toast, tooltip). Cangkang dashboard — sidebar + header — ada di **`app/(app)/layout.tsx`**, dan semua halaman dashboard berada di dalam group itu. **`/login` sengaja di luar** group supaya tampil sebagai halaman penuh, bukan kotak login di dalam navigasi yang belum bisa dipakainya. Halaman baru yang butuh sidebar → taruh di `app/(app)/`; yang tidak (login, error) → di luar.
  - **Identitas user:** `useCurrentUser()` (`hooks/use-current-user.ts`) menyimpan cache di tingkat modul dan dibaca lewat `useSyncExternalStore`, sehingga beberapa pemanggil (sidebar memanggil 2×, panel tim 1×) berbagi **satu** permintaan. Snapshot harus **referensi stabil** — mengembalikan objek baru dari `getServerSnapshot()` memicu error React "should be cached to avoid an infinite loop". Login/logout wajib memanggil `clearCurrentUserCache()`.
  - Konfirmasi/destruktif → **AlertDialog** (jangan pernah `window.confirm()`).
  - Navigasi → komponen `Sidebar` resmi (bukan aside custom).
  - Yang sudah ada dari ReUI di project ini: `stepper.tsx`, `icon-tile.tsx`, `badge.tsx` (di `components/reui/`) + contoh `c-accordion-1`, `c-accordion-6`, `c-carousel-9`, `c-stepper-13`, `c-icon-tile-8` (di `components/examples/`). Cek isi kedua folder sebelum install ulang.
  - Pengecualian yang diizinkan (tidak ada padanan shadcn/ReUI): (a) wrapper `<button>` untuk kartu foto interaktif di `gallery-grid.tsx`, (b) drag & drop reorder pakai Motion `Reorder` (bukan HTML5 drag events) di `product-photo-strip.tsx`, (c) `<input type="file">` tersembunyi yang di-trigger shadcn Button, (d) editor komentar `contenteditable` di `comment-composer.tsx` — karena link affiliate harus **terkunci di dalam satu kotak** yang bisa diketik, dan tidak ada komponen shadcn/ReUI yang mendukung teks bercampang dengan elemen non-hapus di satu kontrol (Textarea hanya memegang teks murni, jadi link di dalamnya bisa terhapus seperti huruf biasa).
  - Kalau review menemukan elemen HTML mentah selain pengecualian di atas, ganti dengan komponen shadcn atau ReUI.
- **Logo platform: pakai logo merek ASLI, bukan ikon generik Lucide.** Untuk TikTok, Facebook, Shopee, dan Threads, logo resmi tersimpan di `public/platform/` dan dipakai lewat helper `platformLogo()` di `lib/platform-logo.ts`. Jangan ganti dengan ikon Lucide (`Share2`, `Store`, dll) — ikon generik tidak merepresentasikan merek dan sudah pernah dipakai sebagai placeholder. Helper mengembalikan logo untuk platform yang dikenal dan `null` untuk yang tidak, jadi pemanggil wajib punya fallback.
  - File: `public/platform/{tiktok,facebook,shopee,threads}.png` — aset statis, di-commit ke repo (bukan object storage, karena ini aset UI bukan konten).
  - Saat render di komponen, pakai `next/image` bung dalam wadah berukuran tetap; untuk `IconTile`/`Badge` cukup `<img>` kecil dengan `alt=""` (dekoratif) bila logo sudah ditemani label teks.
- **Validasi form:** tombol submit tidak boleh disabled karena field belum lengkap — biarkan klik, set flag `attempted`, lalu tampilkan `FieldError` (komponen shadcn `Field` dengan `data-invalid` + `aria-invalid` di kontrol) di setiap field yang kurang. Tombol hanya disabled saat request in-flight (`saving`). Pola rujukan: `new-product-dialog.tsx`, `gallery-upload-sheet.tsx`.
- **Auth dashboard (ADR-0010):** login per staff — tiap human punya username + password + **Peran** (`admin` > `editor` > `viewer`), dibuatkan admin lewat UI Tim atau `pnpm staff:create`; tanpa self-registration.
  - Konvensi route: **GET** pakai `requireAuth()` (auth saja, tanpa hit DB); **mutasi** pakai `requireRole('editor')` atau `requireRole('admin')` (auth + role fresh dari DB, rank berjenjang). Agent/mcp/photos/videos/docs tidak memakai keduanya (gate `AGENT_API_KEY`/publik).
  - Role TIDAK pernah disimpan di token — selalu dibaca dari DB per-request; demosi/arsip member langsung efektif.
  - Secret session = `SESSION_SECRET ?? DASHBOARD_PASSWORD` (fallback kompat). Kalau dua-duanya kosong: mode terbuka (dev) dengan warning — semua request dianggap admin.
  - Verifikasi token ada di 2 tempat yang wajib sinkron: `lib/dashboard-auth.ts` (node:crypto) & `proxy.ts` (WebCrypto) — ubah satu, ubah dua-duanya.
  - **Admin pertama:** database produksi hanya bisa diakses dari jaringan internal Docker (host `db`), jadi `pnpm staff:create --env prod` **tidak bisa** dijalankan dari laptop. Pakai `POST /api/setup/bootstrap-admin` — ia dikunci `BOOTSTRAP_ADMIN_TOKEN` dan **menolak bekerja begitu satu member human pun ada**, jadi pintunya menutup sendiri. Endpoint ini masuk pengecualian `PUBLIC_PATHS` di `proxy.ts` karena sesi tidak mungkin ada sebelum member pertama tercipta.
- **Env:** lihat `.env.example`. Kunci: `AGENT_API_KEY`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL`, `SESSION_SECRET` (login dashboard; fallback `DASHBOARD_PASSWORD`), dan opsional `DATABASE_URL` (produksi).
- **`.env` tidak di-commit** (git-ignored).
- **Dokumentasi API/tools itu WAJIB dan selalu sinkron dengan kode.** Setiap kali ada perubahan pada API agent (endpoint di `app/api/agent/`), ikuti aturan ini tanpa perlu diingatkan:
  - **Tools/endpoint baru** (termasuk hasil eksplorasi): tambahkan definisinya ke `docs/openapi.json` (OpenAPI 3.1 — single source of truth), update tabel tools di `docs/hermes-agent-brief.md`, dan halaman Documentation di website (`app/docs`, render langsung dari spec) akan ikut berubah otomatis.
  - **Endpoint yang dinonaktifkan/diganti** dengan yang lebih efektif: hapus/ubah definisinya di spec, dan catat alasan penggantian (plus tanggal) di ADR (`docs/adr/`) — jangan biarkan docs menggantung ke endpoint yang sudah tidak ada.
  - Prinsip: `docs/openapi.json` harus selalu mencerminkan kondisi endpoint yang benar-benar live; kalau keduanya tidak sinkron, perbaiki docs dulu sebelum lanjut.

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

## Dokumentasi

- `CONTEXT.md` — glosarium domain (sumber kebenaran istilah)
- `docs/adr/` — Architecture Decision Records
- `docs/openapi.json` — OpenAPI 3.1 spec API agent (single source of truth definisi tools; wajib di-update setiap tambah/ubah/nonaktifkan endpoint)
- `docs/deploy-openship.md` — panduan deploy ke VPS via openship
- `docs/hermes-agent-brief.md` — instruksi untuk Hermes agent (serahkan ke agent beserta base URL + AGENT_API_KEY; bagian "Referensi API" berisi tabel tools)

## Workflow

- Selalu baca file yang ada sebelum edit; cek struktur dengan `ls`/`find` dulu, jangan asumsi.
- Commit boleh dilakukan langsung tanpa konfirmasi; **push tetap manual setelah diminta**. Konfirmasi sebelum operasi destruktif (hapus, force push, reset).
- Kalau ada beberapa opsi, jelaskan trade-off.

## Git & Deployment Workflow

- **Model:** clone permanen di laptop (tidak dihapus/di-clone ulang). Sinkronisasi via `git pull` (sebelum kerja) dan `git push` (setelah commit). Tidak pakai worktree.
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
`scripts/setup-backup-cron.sh` & `scripts/backup-postgres.sh` sudah ada. Detail forensik
13 korupsi dalam 8 hari: `.scratch/dev-stale-render/pglite-corruption-forensik.md`.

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
