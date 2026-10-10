# Menghubungkan Automate Tools dari dalam aplikasi

Tanggal: 2026-10-05
Status: diterima
Memperluas: [ADR-0035](0035-registry-automate-tools.md)

## Konteks

Kunci API PostNify harus datang dari luar aplikasi. PostNify tidak punya halaman "API Keys" —
diverifikasi, dan docs CLI generik yang menyebut `Settings → API Keys` ternyata salah. Satu-satunya
jalur obtaining token adalah OAuth device flow, yang pada 2026-10-03 baru dijalankan manual:

```
$ postnify auth:login          # di laptop
→ device code → buka browser → approve
→ salin token pos_…           → tempel di dialog aplikasi
```

Kunci di `.env` produksi juga pernah kedaluwarsa, dan `POSTNIFY_API_KEY` tidak tercantum di tabel
env `docs/deploy-openship.md` sama sekali.

Alasan pengerjaan: **ada staf non-teknis yang harus bisa connect sendiri**, dan semua konfigurasi
lain sudah dari dalam aplikasi — PostNify satu-satunya yang masih butuh terminal.

## Probe vendor (2026-10-04, live)

```
POST https://cli-auth.postnify.com/device/code
→ 200 {device_code, user_code:"2UHY-2GKF",
       verification_uri:".../device/verify", expires_in:900, interval:5}
   tanpa Authorization, tanpa client_id, dan TANPA header CORS

POST https://cli-auth.postnify.com/device/token   {device_code}
→ 400 {"error":"authorization_pending"}       ← RFC 8628 standar
GET  .../device/verify                          → 200, ?code= mengisi field otomatis
```

## Keputusan

### 1. Stateless: browser memegang `deviceCode`, server menyimpan nothing

Urutan dari yang paling menentukan:

**Admin tidak mendapat hak baru.** Kemampuan alur ini cuma `saveEngineCredential` — persis yang
sudah bisa dilakukan `PUT /api/automate-tools/[providerId]` dengan role yang sama. Alur ini hanya
mengubah cara kunci **diperoleh**, bukan siapa boleh menyimpan.

**CSRF tidak bisa menyentuh `deviceCode`.** Penyerang bisa memicu POST, tapi tidak bisa membaca
response tanpa CORS — dan polling butuh `device_code`. Ketiadaan CORS justrulah yang membuat
desain ini aman; kalau auth server ternyata mengirim CORS someday, keputusan ini harus ditinjau.

**Atribusi struktural.** Kalau server yang menyimpan, admin B bisa menyelesaikan alur admin A dan
`logActivity` mencatat siapa pun yang kebetulan menekan.

**Dua admin tidak saling merusak.** `engine_device_grant:postnify` cuma satu baris; admin B memulai
alur akan diam-diam membunuh alur admin A yang sedang jalan.

**Redeploy gratis, dan tidak ada TTL baru.** `app_settings` tidak punya kolom kedaluwarsa dan repo
tidak punya sweeper — tidak ada transient row sama sekali.

Konsekuensi yang disengaja: **tidak ada route cancel**, dan `deviceCode` melewati browser (di
memori, dibersihkan saat dialog ditutup).

### 2. `deviceGrant` terpisah, bukan method di `AutomateToolClient`

Client dibangun **dari** kredensial, sedangkan alur ini justru cara kredensial itu **dibuat** —
`requestCode` tidak butuh kredensial, `exchange` menghasilkan kredensial. Menaruhnya di client
bukan hanya canggung, tapi tidak mungkin secara struktur.

Ditambah `tests/automate-tools-registry.test.ts` menulis provider kedua dengan tangan untuk
membuktikan *"provider #2 = satu file"*. Field-nya **opsional**, dan sebuah test baru mengunci
bahwa provider kedua tetap kompilasi tanpanya.

### 3. Kontrak status endpoint

`pending` = 200 (terus tunggu). Setiap hasil lain terminal dan berarti kode sudah habis:

| Hasil | HTTP |
|---|---|
| `ready` / `pending` / `granted` | 200 |
| `expired` | 410 |
| `denied` | 400 |
| `unsupported` / `unknown_provider` | 404 |
| `engine_error` | 502 (`retryable` dari `AutomateToolError`) |
| `credentials_unavailable` | 503 |

`slow_down` (RFC 8628) → `pending` dengan interval digandakan; memperlakukan itu terminal akan
 menghukum client yang benar. **4xx yang tidak dikenali → terminal** (`denied`): kode yang sama
akan menghasilkan jawaban yang sama, jadi menunggu tidak menolong.

### 4. Dialog tidak memakai `window.open`

Link otorisasi adalah `<a target="_blank">` biasa. Programmatic open yang tidak sinkron dengan
klik adalah hal yang justru diblokir popup blocker.

## Catatan yang menyesatkan

**`access_token` dari device flow ITU API key-nya sendiri**, bukan token sesi — CLI mengirimnya
mentah sebagai header `Authorization`, identik dengan `POSTNIFY_API_KEY`. Jadi ini alur
*minted key*, bukan login, dan **tidak harus** tumbuh dengan semantics logout / refresh / idle
expiry.

**`access_denied` tidak pernah teramati.** Itu RFC 8628, bukan fakta vendor, dan sengaja tidak
diberi verdict sendiri — ia jatuh ke jalur "4xx tak dikenal → terminal". Dicatat supaya tidak
lusa dianggap terverifikasi.

**Tidak ada `refresh_token`.** Spec OpenAPI vendor tidak memuatnya, dan CLI hanya menyimpan
`accessToken`/`apiUrl`/`organizationId`. Ketiadaan refresh token tidak bisa diverifikasi dari luar
sisi vendor — mereka bisa mengirimkannya dan CLI membuangnya. Dirancang untuk "tidak ada refresh".

**`api_url` dari grant sengaja dibuang.** Nilai default kita sama dengan fallback CLI. Vendor
self-hosted akan butuh kolom base URL, dan itu masalah provider #2.

## 5. Dialog hanya satu cara: device flow, tanpa tempel-kunci

Field tempel API key **dihapus** dari UI (2026-10-05, setelah flow-nya dipakai sungguhan).

PostNify tidak punya halaman API keys, jadi token yang ditempel pun harus berasal dari
`postnify auth:login` — terminal yang justru dihapus oleh ADR ini. Dua cara untuk satu pekerjaan,
yang satunya lebih buruk, hanya menambah tempat salah klik. Jadi field-nya dibuang, bukan
disembunyikan.

Endpoint `PUT /api/automate-tools/[providerId]` **tetap ada** untuk deployment yang butuh
override ter-script; tidak ada lagi UI yang memanggilnya. Dialog sekarang hanya menampilkan status
sumber kunci (`Tersimpan di aplikasi` / `Memakai kunci dari server` / `Belum dikonfigurasi`) dan
tombol sambung.

Konsekuensi yang perlu diterima: kalau device flow suatu saat tidak tersedia, tidak ada jalur
manual dari UI. `keyInstructions` di provider masih menyebut CLI, tapi tidak lagi dirender — ia
tetap ada sebagai kontrak API untuk tooling, bukan petunjuk di layar.

## Yang TIDAK diputuskan

- **Siapa yang menjalankan pemeriksaan berkala.** Penundaan ADR-0035 tetap berlaku; alur ini tidak
  memperkenalkan scheduler.
- **Kalau token sering kedaluwarsa.** Tanpa refresh token, penggantian tetap lewat device flow.
- **Satu `pos_…` berlaku lintas akun atau per akun.** Belum bisa dijawab tanpa menjalankan flow
  sungguhan; tidak affect arsitektur di ADR ini.

## Dampak

- `docs/openapi.json` **tidak terpengaruh** — spec itu hanya mencakup 9 path `app/api/agent/**`.
- Tanpa tabel/kolom/migrasi baru.