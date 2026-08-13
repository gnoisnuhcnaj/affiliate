# Thread Posting Dashboard — Design Doc

**Tanggal:** 2026-08-13
**Status:** Approved untuk implementation plan
**Lokasi:** `/Users/janchunsiong/thread-posting` (standalone repo)

## 1. Latar Belakang & Tujuan

Dashboard untuk memonitor dan mengoperasikan kampanye **affiliate marketing di Threads**:

- Mengorganisasi **foto produk + link affiliate** menjadi **koleksi** (misal: "yellow butter outfit") — foto di-arrange agar menarik saat diposting sebagai carousel.
- Melacak **agent AI (Hermes agent, sudah ada)** yang memposting foto + link tersebut sebagai **komentar di postingan orang lain**, sehingga terlihat **seberapa banyak tiap produk sudah tersebar**, dengan link ke komentar & postingan target.
- Setiap hari agent **hunting postingan yang lagi ramai** di Threads; hasilnya di-listing di dashboard lengkap dengan **insights** (likes, komentar, repost, quotes) supaya bisa dimonitor postingan apa yang sedang viral.

**Keputusan kunci (hasil brainstorming):**

| Aspek | Keputusan |
|---|---|
| Bentuk | Standalone di `thread-posting/`, bukan bagian Livou-Suite |
| Bisnis | Affiliate marketing murni |
| Eksekutor | 1 Hermes agent (open-source agent dari Nous Research), rotasi **multi-akun Threads** untuk posting |
| Komunikasi dashboard ↔ agent | **HTTP API + polling** (API key), Hermes punya cron task |
| Deployment | Local-only dulu (Mac user); arsitektur siap migrasi ke cloud |
| Skala | 100+ komentar/hari total semua akun |
| Caption | Template dari user + AI variasi per posting (di-generate Hermes) |
| Hunting keyword | Agent bebas eksplorasi (tanpa daftar keyword dari user) |
| Insights postingan | Metrics lengkap via browser automation Hermes |

**Riset awal tentang Threads official API** (untuk konteks, bukan bagian MVP):
- API resmi mendukung posting foto/carousel, keyword search (mode `TOP`/`RECENT`), dan reply endpoints dengan scope `threads_manage_replies` — tetapi docs tidak secara jelas mendukung "reply ke postingan user lain", dan scraping melanggar ToS Meta.
- Karena itu posting komentar dieksekusi Hermes via **browser automation** (Hermes mendukung cloud browser / Browser Use), bukan official API. Arsitektur dashboard tidak bergantung pada mekanisme ini — kontraknya tetap "Hermes lapor hasil via API".

## 2. Arsitektur

**Next.js monolith (App Router)**: satu aplikasi berisi dashboard UI + API untuk agent.

- **Framework:** Next.js (App Router, TypeScript strict)
- **Styling/UI:** Tailwind CSS + shadcn/ui
- **Database:** SQLite lokal via **Drizzle ORM** (path migrasi ke Supabase Postgres tinggal ganti driver/config)
- **Storage foto:** folder lokal `photos/`, disajikan lewat route publik `/photos/[...]` — cukup karena Hermes agent juga berjalan di Mac yang sama
- **Auth API agent:** `Authorization: Bearer <AGENT_API_KEY>` (key di `.env`, tidak di-commit)
- **Tidak ada di MVP:** login user, multi-user, cloud deploy

```
┌──────────────────────  Mac user  ──────────────────────────┐
│                                                            │
│   ┌────────────────────┐        ┌───────────────────────┐  │
│   │   thread-posting    │        │     Hermes Agent      │  │
│   │   (Next.js app)     │        │                       │  │
│   │                     │  HTTP  │  ① cron: fetch tasks  │  │
│   │  • Manajemen koleksi│◄──────►│  ② eksekusi:          │  │
│   │    foto             │  API   │    - browser: hunting │  │
│   │  • Posting tracker  │(key)   │      + ambil metrics  │  │
│   │  • Hunting viral    │        │    - komentar ke      │  │
│   │  • Kelola akun      │        │      postingan target │  │
│   │                     │        │  ③ lapor hasil        │  │
│   │  SQLite + photos/   │        └───────────────────────┘  │
│   └────────────────────┘               │                    │
│                                        ▼                    │
│                             Threads.com (multi-akun)        │
└────────────────────────────────────────────────────────────┘
```

**Alasan pilihan (vs alternatif):**
- *Vite SPA + Express terpisah:* lebih banyak proses & glue code tanpa benefit untuk 1 app local.
- *Supabase local (Docker):* setup awal paling berat (Docker + Postgres) padahal local-only; Drizzle menjaga pintu migrasi tetap terbuka tanpa membayar biaya setup sekarang.

## 3. Data Model

Drizzle schema, SQLite. Semua tabel punya `id` (text, nanoid) dan timestamp `created_at`; `updated_at` ditambahkan bila dimutasi.

### collections — koleksi foto produk
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `name` | text NOT NULL | misal "Yellow Butter Outfit" |
| `caption_template` | text NOT NULL | template caption untuk agent; placeholder `{link}` akan diganti `affiliate_link` oleh agent saat variasi caption |
| `affiliate_link` | text NOT NULL | URL affiliate yang disebarkan |
| `status` | text NOT NULL (`active`/`paused`) | hanya `active` yang dibuatkan task |
| `notes` | text | catatan bebas (opsional) |

### photos — foto milik koleksi
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `collection_id` | text FK → collections | |
| `filename` | text NOT NULL | path relatif di folder `photos/` |
| `position` | integer NOT NULL | urutan dalam carousel |

### accounts — akun Threads milik Hermes agent
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `username` | text NOT NULL UNIQUE | handle Threads |
| `daily_limit` | integer NOT NULL (default 50) | cap komentar/hari per akun |
| `status` | text NOT NULL (`active`/`paused`) | `paused` tidak diberi task |

### hunts — postingan viral hasil hunting
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `post_url` | text NOT NULL UNIQUE | permalink postingan target (dedup) |
| `author_username` | text NOT NULL | |
| `post_text` | text | isi teks postingan (dari search/browser) |
| `posted_at` | text (ISO) | waktu post asli |
| `hunted_at` | text (ISO) NOT NULL | waktu agent menemukan |
| `status` | text NOT NULL (`new`/`used`/`skipped`) | `used` jika sudah dijadikan target komentar |

### hunt_metrics — insight postingan (dari browser Hermes)
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `hunt_id` | text FK → hunts | |
| `likes` | integer | |
| `replies` | integer | |
| `reposts` | integer | |
| `quotes` | integer | |
| `measured_at` | text (ISO) NOT NULL | kapan metrics diambil |

Satu hunt bisa punya lebih dari satu baris metrics (pengukuran ulang dari waktu ke waktu); dashboard menampilkan yang terbaru.

### tasks — tugas posting untuk agent
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `type` | text NOT NULL (`post_comment`) | satu-satunya tipe di MVP |
| `collection_id` | text FK → collections | koleksi foto + template + link yang dipakai |
| `hunt_id` | text FK → hunts | postingan target (UNIQUE: 1 hunt = 1 task, dedup) |
| `account_id` | text FK → accounts, NULLABLE | akun yang ditugaskan; NULL sampai di-assign |
| `status` | text NOT NULL (`pending`/`assigned`/`done`/`failed`) | |
| `failure_reason` | text | diisi saat gagal |
| `created_at` / `assigned_at` / `completed_at` | text (ISO) | |

### postings — riwayat komentar yang berhasil diposting
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `task_id` | text FK → tasks UNIQUE | 1 task = maksimal 1 posting berhasil |
| `collection_id` | text FK → collections | denormalisasi untuk query tracker |
| `account_id` | text FK → accounts | akun yang mengeksekusi |
| `target_post_url` | text NOT NULL | postingan yang dikomentari |
| `comment_permalink` | text NOT NULL | link langsung ke komentar (untuk klik & lihat) |
| `caption_used` | text NOT NULL | caption final hasil variasi AI |
| `posted_at` | text (ISO) NOT NULL | waktu komentar tayang |

### activity_log — jejak komunikasi agent
| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | text PK | |
| `event` | text NOT NULL | misal `heartbeat`, `tasks_fetched`, `post_reported`, `post_failed`, `hunt_reported` |
| `detail` | text (JSON) | payload ringkas |
| `created_at` | text (ISO) | |

## 4. Agent API Contract

Semua endpoint di bawah `/api/agent/*`, proteksi: header `Authorization: Bearer <AGENT_API_KEY>`. Respons tidak valid → `401`. Body JSON.

### `GET /api/agent/tasks`
Fetch tugas yang boleh dikerjakan.
- Logic: ambil task `pending` yang hunt-nya belum dipakai; assign ke akun `active` yang **usage hari ini < daily_limit** (usage dihitung dari jumlah `postings` akun tsb hari itu); set `account_id` + status `assigned` + `assigned_at`.
- Query param: `?limit=5` (default 5).
- Response: daftar task berisi: task id, `post_url` target, `author_username`, daftar **photo URLs absolut** sesuai urutan — dibangun dari env `PUBLIC_BASE_URL` (default `http://localhost:3000`), misal `${PUBLIC_BASE_URL}/photos/...`, `caption_template`, `affiliate_link`, `account.username` yang harus dipakai.

### `POST /api/agent/tasks/:id/claim`
Konfirmasi task mulai dikerjakan (idempotent; valid hanya jika status `assigned`). Response `{ ok: true }`.

### `POST /api/agent/postings`
Lapor komentar berhasil diposting. Body:
```json
{ "task_id": "...", "comment_permalink": "https://www.threads.net/@user/post/...",
  "caption_used": "...", "posted_at": "2026-08-13T07:00:00Z" }
```
Efek: task → `done`; insert baris `postings`; `activity_log`. Jika `task_id` tidak `assigned` → `409`.

### `POST /api/agent/tasks/:id/failed`
Lapor gagal. Body `{ "reason": "post sudah dihapus" }`. Task → `failed` (tidak otomatis retry; bisa di-reset manual dari UI ke `pending`).

### `POST /api/agent/hunts`
Lapor hasil hunting. Body:
```json
{ "post_url": "...", "author_username": "...", "post_text": "...",
  "posted_at": "...", "metrics": { "likes": 1200, "replies": 340, "reposts": 89, "quotes": 12 } }
```
Efek: upsert hunt by `post_url` (dedup) + insert metrics baru. Jika URL sudah pernah dipakai jadi target (`hunt.status = used`) → tetap diterima tapi ditandai duplikat di response.

### `POST /api/agent/heartbeat`
Body `{}` → catat waktu aktif di `activity_log`; dipakai UI untuk status online/offline agent.

## 5. Halaman Dashboard

Navigation: sidebar kiri, shadcn/ui, light/dark ikut sistem.

1. **Overview** (`/`)
   - Kartu ringkasan hari ini: komentar terposting hari ini, total postingan tersebar (semua waktu), jumlah koleksi aktif, jumlah akun aktif.
   - Sebaran per koleksi: bar list "nama koleksi — N komentar" (klik → filter tracker).
   - Status agent: online jika ada `heartbeat` dalam 1 jam terakhir, else offline + waktu terakhir terlihat.
2. **Collections** (`/collections`, detail `/collections/[id]`)
   - Grid koleksi (thumbnail foto pertama + nama + jumlah foto + total komentar tersebar + status).
   - Detail: upload foto (drag & drop, multi-file), **arrange urutan** (drag reorder), edit nama / caption template / affiliate link, pause/activate, hapus foto/koleksi.
3. **Posting Tracker** (`/tracker`)
   - Tabel semua komentar: waktu, koleksi, akun, target post (external link), permalink komentar (external link), caption (truncate + klik untuk penuh).
   - Filter: koleksi, akun, tanggal; sort default terbaru dulu.
4. **Viral Hunting** (`/hunting`)
   - List hasil hunting per hari: author, preview teks, metrics (likes/replies/reposts/quotes), waktu hunting, status (`new`/`used`/`skipped`).
   - Sort default: engagement (likes+replies+reposts+quotes) tertinggi; toggle ke terbaru.
   - Aksi per baris: "Skip" (tandai tidak akan dipakai). Task dibuat otomatis oleh sistem dari hunt `new` + koleksi `active`.
5. **Accounts** (`/accounts`)
   - Daftar akun Threads Hermes: username, status, daily limit (editable), usage hari ini (progress bar "47/50"), total komentar sepanjang waktu.
   - Tambah/pause/activate akun.

## 6. Automation Rules

- **Task generation:** setiap kali ada hunt baru berstatus `new` atau koleksi berubah jadi `active`, sistem membuat task `post_comment` berpasangan (hunt × koleksi) dengan strategi sederhana: **round-robin koleksi aktif** untuk hunt baru (1 hunt = 1 task, 1 koleksi dipilih bergiliran). User bisa membuat task manual spesifik dari UI bila mau.
- **Dedup:** 1 `post_url` target hanya dibuatkan 1 task (unique constraint); komentar tidak diulang ke post yang sama.
- **Daily cap per akun:** assignment task mengecek usage hari itu; akun yang cap-nya penuh dilewati sampai hari berganti.
- **Stale task recovery:** task berstatus `assigned` lebih dari 1 jam tanpa claim/report otomatis dikembalikan ke `pending` (proteksi bila Hermes crash setelah fetch). Dicek lazy setiap kali `GET /api/agent/tasks` dipanggil.
- **Koleksi `paused`:** tidak diberi task baru; task existing yang belum dikerjakan ikut di-skip (task tetap `pending`, hunt-nya tidak ditandai dipakai).

## 7. Error Handling

- API agent: semua akses dicatat ke `activity_log` (event + timestamp) untuk debugging.
- Task gagal → `failed` + reason; muncul di tracker dengan badge merah; user bisa "Reset ke pending" atau abaikan.
- `POST /api/agent/postings` dengan task yang tidak `assigned` → `409` (mencegah laporan ganda).
- Upload foto: validasi tipe (jpg/png/webp) & ukuran maks 10MB per file; error ditampilkan inline.
- Agent tidak heartbeat > 1 jam → status offline (bukan error yang mengganggu, hanya indikator).
- Tidak ada retry otomatis untuk posting gagal (menghindari spam loop di Threads).

## 8. Testing

- **Unit (Vitest):** logic kritis — daily cap assignment, task generation & dedup, dan validasi API contract (auth, status transition task).
- **Mock agent script** (`pnpm agent:mock`): CLI Node sederhana yang meniru perilaku Hermes (fetch tasks → claim → report posting/hunt/heartbeat dengan data dummy). Dipakai untuk verifikasi end-to-end seluruh flow dashboard tanpa Hermes asli.
- **Manual check:** jalankan app, pakai mock script, pastikan semua halaman menampilkan data yang benar.

## 9. Scope

**In scope (MVP):**
1. Setup project Next.js + Tailwind + shadcn/ui + Drizzle/SQLite
2. Manajemen koleksi (upload, arrange, template, link, pause/activate)
3. Agent API (tasks, claim, postings, failed, hunts, heartbeat) + API key auth
4. Mock agent script untuk testing
5. Halaman: Overview, Collections, Posting Tracker, Viral Hunting, Accounts
6. Automation rules (task generation, daily cap, dedup)
7. Hermes onboarding kit (doc markdown: cara connect API, contoh polling cron, brief eksekusi browser)

**Out of scope (bukan MVP):**
- Login/multi-user, analytics klik affiliate, saran keyword AI, notifikasi, cloud deployment, integrasi official Threads API.

## 10. Hermes Onboarding Kit (deliverable terakhir)

Satu file markdown berisi:
- URL base API + cara pakai `AGENT_API_KEY`
- Contoh polling loop (cron Hermes, misal tiap 30 menit): `GET /tasks` → kerjakan berurutan → lapor `postings`/`failed` → `heartbeat` tiap siklus
- Prosedur eksekusi komentar via browser automation: buka `post_url` target → login/switch ke `account.username` → upload foto (urutan sesuai list, URL lokal) sebagai carousel/reply media → caption = variasi unik dari `caption_template` + selipkan `affiliate_link` → ambil permalink komentar dari URL hasil → lapor
- Prosedur hunting: bebas eksplorasi keyword/hashtag di Threads → ambil metrics (likes/replies/reposts/quotes) dari halaman post → lapor ke `POST /hunts`
- Aturan keamanan: hormati daily cap (dashboard yang menegakkan), jangan komentar ke post yang sama dua kali, variasi caption wajib.

## 11. Risiko & Catatan

- **Risiko banned akun Threads** karena automation komentar — mitigasi: daily cap per akun, rotasi multi-akun, variasi caption, dan skala dimulai dari bawah cap lalu dinaikkan bertahap. Ini risiko yang diterima user sebagai keputusan bisnis.
- **Struktur halaman Threads berubah** bisa mematahkan browser automation Hermes — di luar scope dashboard; Hermes kit mencatat ini sebagai maintenance agent.
- `photos/` berisi file asli — jangan di-commit (masuk `.gitignore`).
