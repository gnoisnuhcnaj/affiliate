# Brief untuk Hermes Agent — Affiliate LivouGroup

Kamu bertugas menyebarkan foto produk affiliate sebagai komentar di postingan Threads yang ramai, dan berburu postingan viral setiap hari. Semua koordinasi lewat HTTP API dashboard.

## Kredensial

- Base URL: `https://affiliate.livougroup.com` (produksi). Untuk development lokal pakai `http://localhost:3000`.
- Header wajib di setiap request: `Authorization: Bearer <AGENT_API_KEY>`
- Foto disajikan sebagai **URL publik object storage** (di payload field `photos[].url`) — bisa langsung kamu download tanpa melewati server app.

## Referensi API (machine-readable)

Definisi lengkap seluruh endpoint — path, method, parameter, schema request/response, dan contoh — ada di **OpenAPI 3.1 spec**: `docs/openapi.json` di repo ini. Ringkasan terbaca manusianya tersedia di dashboard: halaman **Documentation** (menu Sistem).

Daftar "tools" yang kamu punya (9 endpoint):

| Tool | Endpoint | Fungsi |
|---|---|---|
| heartbeat | `POST /api/agent/heartbeat` | Penanda agent hidup |
| fetchTasks | `GET /api/agent/tasks` | Ambil task yang sudah di-assign |
| claimTask | `POST /api/agent/tasks/{taskId}/claim` | Konfirmasi mulai mengerjakan |
| uploadFailureScreenshot | `POST /api/agent/tasks/{taskId}/screenshot` | Upload bukti blocker (multipart); filename = full object key `agent/screenshots/...` |
| failTask | `POST /api/agent/tasks/{taskId}/failed` | Lapor task gagal + alasan |
| reportPosting | `POST /api/agent/postings` | Rekap komentar berhasil + snapshot target |
| reportHunt | `POST /api/agent/hunts` | Setor postingan viral hasil hunting |
| listUnggahanMetricsQueue | `GET /api/agent/unggahan-metrics/queue` | Ambil unggahan yang minta diukur engagement-nya (`limit` 1–100, default 20) |
| reportUnggahanMetrics | `POST /api/agent/unggahan-metrics/report` | Lapor angka engagement satu unggahan (snapshot immutable) |

Brief ini tetap panduan perilaku (urutan kerja, aturan anti-spam); untuk bentuk request/response yang presisi, rujuk spec OpenAPI.

## Koneksi via MCP (opsional, setara dengan REST)

Selain REST di atas, semua tools yang sama tersedia lewat **MCP (Model Context Protocol)** bila runtime kamu mendukungnya:

- **URL:** `https://affiliate.livougroup.com/api/mcp` (produksi) atau `http://localhost:3000/api/mcp` (lokal)
- **Transport:** Streamable HTTP, **stateless JSON mode** — satu POST per exchange, respons JSON polos (tanpa SSE). Tidak ada session id; kirim `initialize` + panggilan berikutnya secara independen.
- **Auth:** header yang sama, `Authorization: Bearer <AGENT_API_KEY>`.
- **Kontrak:** pesan error tool identik dengan error REST; validasi input melalui jalur kode yang sama.

Daftar tools MCP (11):

| Tool | Fungsi |
|---|---|
| heartbeat | Penanda agent hidup |
| fetchTasks | Ambil task ter-assign (`limit` 1–20, default 5) |
| claimTask | Konfirmasi mulai mengerjakan |
| attachFailureScreenshot | Upload bukti blocker — **base64**, bukan multipart: kirim `{taskId, dataBase64, mimeType}`; JPG/PNG/WebP, maks ~7MB decoded; filename = full object key `agent/screenshots/...`, jangan buang prefix |
| failTask | Lapor task gagal + alasan |
| reportPosting | Rekap komentar berhasil + snapshot target |
| reportHunt | Setor postingan viral hasil hunting |
| listContentPhotos | Baca (read-only): item library foto berjenis Single Photo saja — url publik, produk, brand, PIC, link efektif (`limit` maks 50, filter opsional `productId`) |
| getTrackerSummary | Baca (read-only): task per status, sisa kuota harian tiap akun (batas hari WIB), hunt baru, 5 posting terakhir |
| listUnggahanMetricsQueue | Ambil unggahan yang minta diukur engagement-nya (`limit` 1–100, default 20) |
| reportUnggahanMetrics | Lapor angka engagement satu unggahan — nama metric bebas, maks 30 key numerik ≥ 0; jadi snapshot immutable |

REST tetap antarmuka utama dan referensi perilaku; kedua jalur menulis ke database yang sama. Tool tulis HANYA mencakup siklus posting-tracker — master data (produk/content/akun) tidak bisa diubah lewat MCP.

## MCP workspace per-user (inventory internal; kontrol native terpisah)

Jalur `/api/agent-mcp` berbeda dari `/api/mcp` di atas. OAuth per-user memakai PKCE S256 dan grant workspace/perangkat; **AGENT_API_KEY bukan credential untuk jalur baru**. Gate inventory internal single-company terpisah (ADR-0070): default off/503, wajib Supabase + exact workspace/org/app + restricted runtime. Per 2026-12-03 produksi inventory/status Windows–website telah diaktifkan dan connector 0.1.2 lulus restart serta cabut-pasang USB; ini **bukan** bukti acceptance OAuth client atau kontrol HP produksi. Customer/business/native-control tidak otomatis terbuka karena inventory aktif. Target remote native MCP dan pemisahan izin kontrol dicatat di ADR-0072.

| Tool internal M1 | Fungsi | Status |
|---|---|---|
| `list_devices` | Status perangkat yang disetujui grant; tanpa serial/screenshot/kontrol | SDK + restricted PostgreSQL integration tested; inventory produksi aktif, acceptance OAuth/MCP client produksi belum diverifikasi |

Authorization/token/revoke `/api/agent-auth/{authorize,token,revoke}`, metadata dan Agent Access source memakai gate internal inventory, sementara register/grants generik dan native review/customer route tetap diblokir. Bridge `/api/internal-inventory/bridge` hanya pair/heartbeat lewat credential mesin; bukan API Hermes dan bukan endpoint kontrol. Source Agent Access kini menyediakan pengelolaan pairing Windows melalui `/api/internal-inventory/connections` (GET status; POST create/revoke). Ini endpoint browser dengan fresh opaque Supabase session, same-origin mutation, status Founder yang diverifikasi fresh dari company-owner IAM, serta izin Kelola Accounts pada workspace konfigurasi server, bukan API Hermes/Bearer. Admin biasa dengan Kelola Accounts saja ditolak 403 untuk daftar koneksi, membuat pairing, dan revoke; perubahan hak Admin di fitur lain tidak dilakukan. Unduhan pairing berbentuk `{origin,bridgeId,code}` sekali pakai; token mesin dan hash tidak ditampilkan. Pembuatan pairing internal dibatasi persisten 10/menit dan maksimal 100 bridge historis per workspace (termasuk expired/revoked); jika batas tercapai endpoint mengembalikan 429. Histori/device tidak dihapus otomatis; penambahan setelah hard cap memerlukan review arsip operator, bukan reset counter atau hapus credential sembarangan. Provisioning inventory memakai capability role terbatas yang terpisah; deployment inventory produksi telah diverifikasi per 2026-12-03. Template browser ada di `scripts/internal-inventory-browser-grants.sql`; jangan menjalankannya ulang atau menganggap role inventory mencakup OAuth/control. Tidak ada auto-bootstrap owner/workspace. Detail ADR-0070 dan `docs/research/scoped-agent-mcp.md`. Kontrol HP dan full upstream tools adalah pengembangan berikutnya, bukan syarat rilis koneksi `devices:read`.

### Native control (source lokal, belum rilis)

Selain alat HP, sambungan ini membawa data website (ADR-0105): `livou_list_content`, `livou_list_products`, `livou_list_accounts`, `livou_list_uploads` (hanya baca; `search` dan `limit` 1–100 opsional), serta `listUnggahanMetricsQueue` dan `reportUnggahanMetrics`. Ditolak dengan pesan jelas bila pemilik belum menyalakan *Data website* untuk sambungan itu.

`/api/agent-mcp/native` menyediakan lifecycle MCP POST initialize/request dan DELETE sesi; GET standalone SSE ditolak 405 sebelum pemeriksaan session handle. Memerlukan grant `devices:control` (default 12 jam, maksimal 24 jam per ADR-0074), bukan grant inventory. Sesuai ADR-0073 audience OAuth kontrol cocok tepat `/api/agent-mcp/native`; audience inventory tetap `/api/agent-mcp` dan grant read tidak dapat dipakai untuk control. Authorize, token, revoke dan RFC 7591 dynamic client registration (`POST /api/agent-mcp/native/register`, public PKCE `token_endpoint_auth_method: none`, rate-limited) berjalan pada runtime native terpisah; browser consent melalui GET/POST `/api/agent-mcp/native/auth/{workspaceId}` (atau alias `current`) memakai sesi staff fresh dan mengembalikan `mcpUrl`. Antrean persetujuan per-perintah (`/api/agent-mcp/native/operations`) telah dihapus: perintah dieksekusi langsung selama grant kontrol aktif, dengan `mcp-session-id` tetap berjalan mulus melintasi rotasi `refresh_token`. Gateway memisahkan error autentikasi `401` (`WWW-Authenticate` + `scope="devices:control"`) dari error connector/HP offline `503` JSON-RPC. UI `/agent-access/native` dan tab Koneksi Perangkat memakai endpoint browser tersebut untuk consent, durasi sesi, dan daftar grant/revoke. Native authorization-server discovery `/.well-known/oauth-authorization-server/api/agent-mcp/native` (kini mengiklankan `registration_endpoint`), protected-resource metadata `/.well-known/oauth-protected-resource/api/agent-mcp/native`, serta fallback root `/.well-known/oauth-protected-resource` (404 saat nonaktif) terpisah dari inventory; actual client interoperability belum diverifikasi di produksi.

Windows source mode `--native-control` memakai pairing tersimpan dan persetujuan lokal baru; katalog (TTL 24 jam)/poll/checkpoint/complete outbound ke POST `/api/internal-native`. Kedua builder installer status existing tetap menonaktifkan mode kontrol; candidate internal native memakai profile build terpisah yang eksplisit, tanpa mengganti identitas pairing. Seluruh schema/results katalog Mobile MCP upstream dipertahankan termasuk `mobile_list_available_devices` yang difilter ke perangkat delegasi serta file relatif/workspace yang di-sandbox di direktori kerja connector. Flag `NATIVE_MCP_CONTROL_ENABLED` default false dan tiga pool native terpisah wajib; role inventory/owner tidak menjadi fallback. Belum deploy, actual client interoperability atau hardware acceptance produksi. Checklist: `docs/research/remote-mobile-mcp-acceptance.md`.

## Siklus kerja (cron, tiap 30 menit)

1. `POST /api/agent/heartbeat` — body `{}`.
2. `GET /api/agent/tasks?limit=5` — ambil task. Setiap task berisi:
   - `taskId`, `postUrl` (postingan target), `authorUsername`
   - `photos` (daftar `{url, affiliateLink, tiktokAffiliateLink, productName, brand}` — foto Content yang harus dilampirkan, berurutan: Content Single Photo = 1 foto, Content Carousel = cover lalu slide 2..N. Slide ke-N memakai produk ke-N; slide yang melebihi jumlah produk jatuh ke produk utama, jadi setiap foto selalu punya link affiliate. Reel tidak pernah jadi task. Setiap foto punya link efektif Shopee, link efektif TikTok (bisa null bila tidak ada link TikTok), nama produk, dan brand-nya sendiri; link di-resolve LIVE dari kondisi produk terbaru saat fetch), `caption` (caption SIAP PAKAI: template global dengan `{produk}` dan `{link}` sudah tersubstitusi — dirender fresh tiap fetch), `captionTemplate` (template mentah, untuk kompatibilitas), `affiliateLink` (link foto pertama)
   - `accountUsername` (akun Threads yang WAJIB dipakai untuk task ini)
   - Jika `tasks` kosong, berhenti siklus ini.
3. Untuk setiap task, berurutan:
   a. `POST /api/agent/tasks/{taskId}/claim` — body `{}`.
   b. Eksekusi komentar via browser automation:
      - Pastikan login/switch ke akun `accountUsername`.
      - Buka `postUrl`, balas (reply) postingan tersebut.
      - Upload semua foto dari `photos[].url` sebagai carousel pada balasan, sesuai urutan. Setiap foto merepresentasikan produk dengan `affiliateLink`-nya masing-masing.
      - Tulis caption: pakai field `caption` — sudah jadi, link affiliate sudah tersubstitusi; tinggal copy. Boleh parafrase ringan untuk variasi anti-spam, TAPI jangan pernah mengubah/menghapus link affiliate di dalamnya. Setiap foto punya `productName` dan `brand` — boleh menyebutnya secara natural bila parafrase.
      - Kirim komentar, lalu ambil permalink komentar dari URL/browser.
      - **Ambil snapshot postingan target** langsung dari halaman postingan (Threads tidak punya API publik untuk ini, jadi baca dari browser saat masih terbuka): isi teks postingan (`postText`), username pemilik postingan, dan angka engagement yang terlihat SAAT ITU — likes, replies, reposts, quotes (bukan realtime; angka di momen komentar diposting saja).
   c. Lapor hasil:
      - Berhasil: `POST /api/agent/postings` dengan body
        `{ "taskId": ..., "commentPermalink": "https://www.threads.net/@<akun>/post/<id>", "captionUsed": "<caption final>", "postedAt": "<ISO 8601>", "targetSnapshot": { "authorUsername": "<pemilik postingan>", "postText": "<isi postingan>", "metrics": { "likes": 1200, "replies": 340, "reposts": 89, "quotes": 12 } } }`
        (`targetSnapshot` opsional tapi sangat diharapkan — dipakai dashboard untuk menampilkan detail aktivitas per akun. Boleh parsial: kalau ada bagian yang tidak terbaca, kirim saja bagian yang ada — dashboard hanya menampilkan field yang ada.)
      - Gagal: `POST /api/agent/tasks/{taskId}/failed` dengan body `{ "reason": "<alasan singkat>" }`

## Hunting harian (cron, sekali per hari pagi)

1. Jelajahi Threads dengan **seed keyword fashion Indonesia** di bawah ini (kombinasikan dan variasikan antar siklus; cari yang sedang ramai):
   - `OOTD Shopee`, `racun Shopee`, `racun outfit`
   - `#OOTDIndonesia`, `#OutfitOfTheDay`
   - `rekomendasi outfit`, `inspirasi outfit`, `mix and match outfit`
   - `outfit hijab`, `outfit kantor`, `outfit kondangan`, `outfit kuliah`
   - `fashion lokal`, `brand lokal Indonesia`, `thrift outfit`
2. Untuk tiap kandidat postingan viral (target: kumpulkan 20-30 kandidat):
   - Buka postingannya di browser, catat angka likes, komentar (replies), reposts, quotes.
   - `POST /api/agent/hunts` dengan body:
     `{ "postUrl": "...", "authorUsername": "...", "postText": "...", "postedAt": "<ISO jika ada>", "metrics": { "likes": 1200, "replies": 340, "reposts": 89, "quotes": 12 } }`
3. Dashboard otomatis membuat task dari hunt baru; kamu akan mengeksekusinya di siklus berikutnya.

## Pengukuran metrik unggahan (polling opsional)

Staff bisa menekan tombol **Sync** di halaman Uploaded untuk meminta pengukuran ulang engagement sebuah unggahan. Unggahan dengan binding Buffer memakai insight API read-only langsung; baris lain tetap memakai antrean Hermes berikut. Antrean diterima bukan Success: UI menunjukkan Menunggu sampai laporan pengukuran tersimpan. Kontrak request agent tidak berubah. Siklus Hermes:

1. `GET /api/agent/unggahan-metrics/queue` (atau MCP `listUnggahanMetricsQueue`) — polling tiap 1–2 menit cukup. Item berisi `{id, platform, linkUpload, accountName}`.
2. Untuk tiap item: buka `linkUpload` di browser dengan akun yang sesuai, baca angka engagement yang terlihat.
3. `POST /api/agent/unggahan-metrics/report` (atau MCP `reportUnggahanMetrics`) dengan `{id, metrics, measuredAt?}`:
   - `metrics` nama key-nya bebas tapi konsisten per platform — mis. Threads: `views, likes, comments, shares, reposts`; TikTok: `views(plays), likes, comments, shares, saves`; Shopee video: `likes, comments`. Nilai angka ≥ 0, maksimal 30 key.
   - Setiap laporan disimpan sebagai **snapshot immutable**; dashboard menampilkan nilai terbaru + delta terhadap snapshot sebelumnya. Jangan khawatir "menimpa" data lama — tidak mungkin.
   - Snapshot/nilai terbaru disimpan atomically dan nilai commerce manual dipertahankan. Laporan sync yang diantrekan mencatat Success beserta waktunya; data tetap tersedia sesudah browser ditutup.
   - Laporan menghapus item dari antrean. Item tetap muncul di antrean sampai laporan diterima. Belum ada payload laporan gagal Hermes; antrean tanpa laporan tetap Menunggu, bukan Success atau Fail yang ditebak.

## Melaporkan hasil komentar (WAJIB lengkap)

Saat berhasil mengirim komentar, **wajib** sertakan `targetSnapshot` lengkap — termasuk `metrics` pada **detik komentar dikirim** (bukan angka sebelumnya):

```
POST /api/agent/postings
{ "taskId": "...", "commentPermalink": "...", "captionUsed": "...", "postedAt": "<ISO>",
  "targetSnapshot": { "authorUsername": "...", "postText": "...",
                      "metrics": { "likes": 1200, "replies": 340, "reposts": 89, "quotes": 12 } } }
```

Jika sebagian angka tidak terbaca di halaman, kirim yang terbaca saja — tetapi jangan pernah mengirim laporan tanpa `metrics` sama sekali bila halaman menampilkannya.

## Melaporkan kegagalan (model blocker)

Laporkan task sebagai `failed` **hanya bila ada blocker nyata** yang menghalangi pengiriman komentar — contoh: challenge/CAPTCHA, rate limit, sesi login habis, error teknis. Post yang dihapus atau tidak bisa dibuka juga termasuk blocker.

Urutan langkah saat gagal:

1. **Ambil screenshot kondisi blocker** di browser.
2. Upload screenshot: `POST /api/agent/tasks/{taskId}/screenshot` (multipart/form-data, field `screenshot`).
3. Lapor gagal: `POST /api/agent/tasks/{taskId}/failed` dengan body `{ "reason": "<jelaskan blockernya secara spesifik>" }`.

Reason wajib spesifik dan jelas (mis. "challenge muncul saat klik tombol like", bukan sekadar "gagal") — alasan + screenshot ini menjadi bahan evaluasi dan training perilaku agent.

## Aturan wajib

- Jangan pernah komentar dua kali di postingan yang sama (dashboard sudah mencegah lewat task, tapi tetap cek di browser bila ragu).
- Variasi caption wajib — komentar identik beruntun memicu deteksi spam. (Basisnya field `caption` yang sudah jadi; variasi berupa parafrase ringan tanpa mengubah link affiliate.)
- Hormati jeda natural antar komentar (beri jeda beberapa menit per komentar).
- Jika Threads menunjukkan challenge/CAPTCHA/limit pada satu akun, hentikan akun itu siklus tersebut dan laporkan task sebagai failed mengikuti **model blocker** di atas.
- Caption maksimal pendek dan sopan; jangan spam emoji berlebihan.
