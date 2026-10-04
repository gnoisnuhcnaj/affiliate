# Registry Automate Tools, kredensial di dalam aplikasi, dan kolom engine_provider

Tanggal: 2026-10-03
Status: diterima
Memperluas: [ADR-0021](0021-postnify-sebagai-mesin-auto-schedule.md) dan
[ADR-0022](0022-tiga-kelas-mesin-publikasi.md) — keduanya sudah menetapkan Postnify sebagai
mesin pertama dan tiga kelas mesin, tanpa pernah membuat "provider" menjadi konsep di kode

## Konteks

> Catatan istilah (2026-10-04): teks di bawah memakai "mesin" sebagai ejaan lama.
> Istilah domain sekarang adalah **Automate Tools** — lihat CONTEXT.md.

Kunci API PostNify di `.env` **kedaluwarsa** pada 2026-10-03: server menjawab
`401 Invalid OAuth token`, dan `postnify auth:status` gagal juga. Kunci itu hanya bisa diperbaiki
di `.env` lalu restart. Setiap kali kedaluwarsa, orang harus masuk server.

 Di balik itu ada dua sebab yang lebih dalam:

1. **Kredensial hanya hidup di env.** Tidak ada tempat di aplikasi untuk menyimpan kunci mesin,
   padahal aplikasi **sudah** punya tempat untuk hal yang sama persis — `lib/crypto.ts`
   (AES-256-GCM + `CREDENTIALS_SECRET`) menyimpan password registry, dan `app_settings`
   (sejak migrasi 0027) sudah jadi tempat konfigurasi (`caption_template`). Kredensial mesin
   masuk ke tempat yang sudah ada; tidak perlu tabel baru, tidak perlu migrasi baru.

2. **"Provider" tidak pernah jadi konsep.** ADR-0022 menetapkan tiga kelas mesin
   (API / Browser / Perangkat) dengan Postnify sebagai satu-satunya implementasi. Namun endpoint
   dan tipe masih bernama vendor: `PUT /api/accounts/[id]/postnify`, `PostnifyStageClient`,
   `PostnifyClient`. Pola penamaan di `lib/api-accounts.ts:59-70` sudah netral di sisi baca
   (`engineStatus`, `engineIntegrationId`, `engineCheckedAt`) — jadi batas itu sudah digambar,
   tapi hanya di satu sisi.

Selain itu, dialog sambung meminta `integrationId** diketik manual** — taken dari dashboard
mesin. Padahal `listIntegrations()` (kemampuan membaca daftar akun yang tersambung di mesin)
sudah ada sejak 2026-09-04 dan **tidak punya satu pun caller produksi**: hanya dipakai untuk
memvalidasi mapping yang sudah ada. Kemampuan yang tepat itu ada, tapi tidak dipakai untuk
memilih.

## Keputusan

### 1. Registry provider

`lib/engines/` menjadi rumah semua mesin. `EngineProvider` menyatakan **apa** sebuah mesin
(id, label, platform yang bisa ditangani), `EngineClient` menyatakan **apa** yang bisa dilakukan
(daftar akun, kirim, baca status), dan `PROVIDERS` adalah peta `id → provider`.

Provider #2 = satu file baru plus satu baris di `PROVIDERS`. Halaman, schema, dan aturan antrean
tidak tersentuh — persis prinsip yang ADR-0022 sudah tulis, yang selama ini belum dieksekusi.

`EngineProvider` juga mendeklarasikan **platform mana yang bisa diposting penuh** secara
otomatis. PostNify *bisa* Explosive-address integrasi TikTok, tetapi workflow-nya butuh keranjang
dan musik yang dipilih saat upload — jadi TikTok *addressable* tanpa jadi *auto-publishable*.
Fakta itu adalah fakta domain (ADR-0022), bukan detail implementasi, jadi ia tinggal di provider
dan bukan di satu array hardcoded.

### 2. Normalisasi status di seam

`'PUBLISHED'` saat ini dibandingkan di empat tempat: `lib/auto-schedule.ts:71`
(`ENGINE_PUBLISHED`), `:473`, `lib/publication-reconcile.ts:58`, dan `lib/postnify.ts:54` (dok);
`'QUEUE'` di `:72`; `'FAILED'`/`'ERROR'` di `lib/publication-reconcile.ts:70`. Provider #2 akan
butuh empat edit terkoordinasi, bukan satu file.

Sekarang status dinormalisasi **di provider** menjadi tipe tertutup
`'queued' | 'published' | 'failed' | 'unknown'`.

**State yang tidak dikenali → `'unknown'`, bukan `'published'` dan bukan `'failed'`.** Ini pilihan
paling penting di ADR ini. `syncRows` hanya menyelesaikan baris ke `completed` saat
`status === 'published' && releaseUrl` ada, jadi:
- memetakan state tak dikenal ke `published` menulis Unggahan dengan URL yang tidak dimiliki;
- memetakannya ke `failed` mengundang retry atas posting yang mungkin **sudah tayang**;
- memetakannya ke `unknown` membiarkan baris menunggu — dan itu satu-satunya pilihan yang tidak
  mengarang fakta.

Biayanya: baris bisa terjebak `progress` lebih lama daripada yang seharusnya. Itu lebih baik
daripada baris yang ditandai gagal padahal sudah tayang, dan lebih baik daripada Unggahan dengan
URL karangan.

### 3. Kredensial mesin: aplikasi dulu, env sebagai fallback

Kunci disimpan di `app_settings` dengan kunci `engine_api_key:<providerId>`, **terenkripsi** dengan
`lib/crypto.ts` yang sudah ada. Urutan pembacaan: **baris DB (didekripsi) → env**.

DB lebih dulu supaya staf bisa mengganti kunci kedaluwarsa tanpa deploy — justru itu alasan
penggunaan fitur ini. Env kedua supaya deployment yang belum pernah menyentuh UI tidak berubah
apa pun.

Aturan yang menyertainya:

- **Tidak ada route yang pernah mengembalikan kunci.** Hanya `{ configured, source }`, dengan
  `source` = `'app' | 'env' | null`. Kalau `source === 'env'`, dialog menyatakan itu secara terbuka —
  admin yang menyimpan kunci baru harus tahu mana yang sekarang hidup.
- **`CREDENTIALS_SECRET` tidak ada** → route tulis menjawab
  `credentialsUnavailableResponse()` (503), persis seperti `POST /api/accounts` untuk password.
  Jalur **baca** justru degrade: `resolveEngineCredential` mengembalikan `null`, bukan melempar,
  sehingga env fallback tetap jalan dan halaman yang tidak butuh kunci tidak ikut mati.
- **Event dicatat, nilai tidak.** `logActivity(..., 'engine_api_key_updated', { providerId, source })`.
- **Kunci mesin dan password registry memakai `CREDENTIALS_SECRET` yang sama.** Kehilangan kunci itu
  membuat keduanya tidak bisa dibaca lagi — dialog menyatakan ini di samping field.

Tidak ada key untuk base URL di v1: `POSTNIFY_API_URL` sudah menutup kebutuhan self-hosting, dan
kunci kedua untuk deployment hipotetis adalah keputusan yang harus dibuat saat ada yang benar-benar
mendeploy.

### 4. Kolom `accounts.engine_provider` — koreksi, bukan bersihannya utang

Ini membatalkan posisi awal "jangan sentuh kolom". `accounts.postnifyIntegrationId` menyimpan id
**tanpa mencatat provider mana yang menerbitkannya**, dan `lib/publication-dispatch.ts:269`
menggunakannya apa adanya:

```ts
const submitted = await deps.client.submitMain({
  integrationId: String(account?.postnifyIntegrationId),
```

Begitu provider #2 ada, Akun yang terlink ke provider #2 akan memakai id itu pada client yang salah
— **tanpa error sama sekali**, hanya posting yang tidak mendarat. Itu kondisi silent, dan silent
adalah yang paling mahal karena tidak ada yang melihatnya.

Jadi `engine_provider` ditambah, bukan mengganti:

```sql
ALTER TABLE "accounts" ADD COLUMN "engine_provider" text DEFAULT 'postnify';
```

**Kolom `postnify_*` yang ada dibiarkan.**  alasannya lebih dari sekadar estetika:

- Rename lewat Drizzle menghasilkan `DROP` + `ADD`, dan `lib/migration-safety.ts` mengklasifikasikan
  `DROP COLUMN` sebagai `destructive` — pre-commit hook akan menolaknya.
- Migrasi berjalan otomatis saat app start di produksi (`db/index.ts:34`). Dipaksa bypass berarti
  data link staf hilang.
- Default `'postnify'` menutupi seluruh insert lama, jadi **nol test perlu diubah** — dan
  tidak-adanya churn test itu sendiri adalah argumen untuk pilihan ini.
- Nama vendor di sisi baca sudah tidak terlihat staf sejak `engineStatus` (ADR-0022).

`ALTER TABLE … RENAME COLUMN` tulisan tangan adalah follow-up yang tepat, tetapi ia milik provider #2.

**Tidak boleh ada pembacaan kolom mentah.** Semua resolusi provider lewat
`providerForAccount(row)`; kalau sebuah query lupa memfilter provider, ia akan menyelesaikan Akun
terhadap mesin yang salah, secara diam-diam.

### 5. Route `/api/accounts/[id]/postnify` dibiarkan

Sudah dipertimbangkan dan ditolak. Nama vendor di URL tidak dilihat staf, view/UI sudah netral,
dan me-rename menambah diff tanpa manfaat apa pun yang terlihat. Kalau nanti ada provider #2, route
sibling per provider cukup — registry sudah menyediakan tempatnya.

### 6. Dialog: dua tahap, dan tidak ada input teks

Kolom "Mesin" menjadi kontrol; dialognya dua tahap — pilih **mesin** (disaring per platform), lalu
pilih **akun** di mesin itu, diambil dari `GET /api/engines/[providerId]/accounts`.

Input `integrationId` dihapus, dan bersama dengan itu alasannya di doc comment lama
("id comes from the engine's dashboard"). Konsekuensinya harus dicatat terang-terangan: **tidak
ada lagi cara menyambungkan Akun yang akun mesinnya tidak terdaftar di mesin.** Kalau ini eventually
menggigit, perbaikannya adalah satu flag — sebuah checkbox "tampilkan semua akun mesin" yang
meminta ulang tanpa filter platform — bukan kembali ke teks bebas. Teks bebas itulah yang
memungkinkan id platform-salah ditempel di tempat pertama.

Untuk platform yang tidak punya mesin capable, dialog menampilkan penjelasan
(ReUI `Alert`), **bukan** dropdown yang diam-diam dinonaktifkan: dropdown kosong dibaca sebagai
"mesin ini tidak punya akun", dan itu kebingungan yang persis harus dihindari.

### 7. Outage mesin tidak boleh terlihat seperti kegagalan per-Akun

`listEngineAccounts` mengembalikan union terdisriminated. `engine_error` **tidak punya field
berbentuk akun sama sekali**, sehingga secara fisik tidak bisa dirender sebagai daftar kosong.
Perbedaannya juga dijaga: `unconfigured` ("belum ada kunci") ≠ `engine_error` ("kunci salah atau
mesin mati") — keduanya beda perbaikan, seperti `unknown` ≠ `broken` di Status Koneksi Automate Tools.

`platform_unsupported` dijawab **sebelum** client dibangun: nol panggilan jaringan, dan Akun Shopee
tidak pernah menyebabkan perjalanan bolak-balik ke PostNify.

## Yang sengaja TIDAK diputuskan

- **Mesin browser untuk TikTok** dan **mesin perangkat untuk Shopee** (ADR-0022). tidak berubah; yang
  baru adalah cara mendaftarkannya nanti — menambah provider, bukan mengubah halaman.
- **Siapa menjalankan pemeriksaan berkala.** Tetap manual ("Periksa Koneksi"), karena aplikasi ini
  belum punya scheduler (`crontab` masih kosong).
- **Rename kolom `postnify_*` dan route `/postnify`.** Lihat §4 dan §5.
- **Aktivasi komentar otomatis.** `COMMENT_AUTOMATION_SUPPORTED` tetap `false` dengan alasan
  auth-path PostNify yang tidak berubah: endpoint komentar ada di spec-nya, tapi di permukaan
  session-auth, sedangkan kunci API kita hanya dihormati di `/public/v1/*`. Sekarang fakta itu
 tidur sebagai properti `EngineProvider.supportsComments`, bukan konstanta global.

## Konsekuensi

- **`docs/openapi.json` dan `docs/hermes-agent-brief.md` tidak perlu disentuh.** Spec itu hanya
  mencakup 9 path `app/api/agent/**`, dan route Akun tidak termasuk. Ini dicatat supaya
  reviewer tidak mencarinya.
- **Surface agent tidak tersentuh.** Tidak ada referensi mesin di `app/api/agent/**`; Hermes tetap
  tidak terlibat dalam mempublikasikan unggahan (ADR-0022).
- **`API_SERVABLE_PLATFORMS` dan `COMMENT_AUTOMATION_SUPPORTED` tetap diekspor** dari
  `lib/auto-schedule.ts`, tetapi jadi **turunan** dari registry, sehingga ada satu sumber kebenaran
  dan test yang sudah ada tidak perlu ditulis ulang.
- **Urutan pemeriksaan `availabilityForRow` tidak boleh diurutkan ulang.** `reasonCode` dibaca
  sebagai string oleh `components/auto-schedule-publication.tsx:170`; mengurutkan ulang mengubah
  kode mana yang dilaporkan dan karena itu mengubah badge mana yang hijau.
- **`engineConfigured` di `components/workspace.tsx:60` sudah mati** (dideklarasikan, tidak pernah
  dibaca — nilainya yang dipakai UI adalah `row.auto.reasonCode`). Boleh dibiarkan; lebih baik
  dicatat daripada diam-diam mengubah bentuk payload publik.
- Menambah provider butuh satu file + satu baris di `PROVIDERS`. Ada test kontrak yang menjaga
  klaim itu — `providersForPlatform('shopee')` kosong adalah assertion, sehingga menambahkan mesin
  Shopee nanti adalah perubahan yang terlihat, bukan-number yang diam-diam berubah.
