# Verifikasi mapping menyertakan platform dan handle

Tanggal: 2026-10-05
Status: diterima
Memperluas: [ADR-0021](0021-postnify-sebagai-mesin-auto-schedule.md) dan
[ADR-0035](0035-registry-automate-tools.md)

## Konteks

`syncAccountConnections` hanya bertanya *"id integrasi ini masih ada di daftar engine?"*. Ia tidak
pernah bertanya *"akun ini benar-benar akun saya?"*.

Buktinya ada di tipe datanya sendiri: `ConnectionCheckRow` sudah membawa `username` dan `platform`
dari database, dan **keduanya tidak pernah dibaca**. Kombinasi ini membuat mapping ke akun yang
salah lolos tanpa error — tidak ada suara, tidak ada peringatan, tidak ada apa-apa.

Yang memperburuk: `linkAccountToIntegration` membuat **nol** panggilan engine. Menempel id dari
dialog sudah benar secara teknis, dan sepenuhnya mungkin menunjuk akun orang lain.

## Keputusan

### 1. integration yang TERDAFTAR belum tentu akun yang BENAR

Diurutkan dari yang paling menentukan:

| Kasus | Status | `checkedAt` |
|---|---|---|
| `integrationId` null | `unknown` | null |
| engine tak terjangkau / tak ada client | `unknown` | null |
| id tidak ada di daftar engine | `broken` | dicatat |
| id ada, `platform` ≠ platform Akun | **`mismatch`** | dicatat |
| id ada, platform cocok, handle ≠ username | **`mismatch`** | dicatat |
| id ada, platform + handle cocok | `connected` | dicatat |
| id ada, `profile === null` | `unknown` | **null** |
| `username` Akun kosong | `unknown` | **null** |

Dua baris terakhir penting: kalau tool tidak mengekspos handle, itu **"tidak bisa diverifikasi"** —
bukan bukti gagal. Arah itu membuat badge tidak akan pernah menyiratkan koneksi yang salah sebagai
yang benar.

**"Tidak terjangkau menang atas mismatch"** — baris yang engine-nya tak bisa dihubungi tetap
`unknown`, karena kita memang tidak melihat apa pun. Pemeriksaan identitasnya jalan *setelah* cek
keterjangkauan.

### 2. `mismatch` jadi status keempat, bukan menyatu ke `broken`

Perbaikannya berbeda total:

- `broken` → integrasi hilang → **sambung ulang / ganti token**
- `mismatch` → integrasi **ada dan sehat**, menunjuk akun yang salah → **pilih ulang di registry**

Kalau dipaksa jadi `broken`, admin melihat "Disconnected", melakukan yang tepat untuk token mati
(re-sambung), membuka dialog yang sama, memilih id yang sama, melihat "Disconnected" lagi — dan
mengulang. **Setiap putaran membakar satu otorisasi browser.** Admin yang diberi tahu salah sama
sekali lebih buruk daripada yang diberi tahu apa pun, karena mereka membakar sesi PostNify lalu
menyalahkan aplikasi.

Ini persis doktrin yang sudah dipakai dua kali: `unconfigured` ≠ `engine_error` (ADR-0035),
`unknown` ≠ `broken` (CONTEXT.md). Keduanya ada justru karena perbaikannya berbeda.

Spesifikasi:

| | Nilai |
|---|---|
| String DB | `'mismatch'` — free text, **tanpa migrasi** |
| Label badge | `Wrong Account` (English; dinamai dari FAKTA, bukan kesehatan) |
| Variant badge | `destructive` — sama seperti `broken`; pembeda ada di label & subtext |
| Subtext | `wrong account linked` |
| reasonCode | `connection_mismatch` |
| Reason (Indonesia) | `Koneksi menunjuk integrasi yang salah — pilih ulang di registry Akun` |

⚠️ **Badge `mismatch` WAJIB destructive.** `LABELS[status] ?? LABELS.unknown` adalah fail-safe yang
benar untuk `broken` — status tak dikenal tidak boleh tampil sebagai kegagalan. Tapi untuk
mismatch, fallback itu menyesatkan: ia akan merender "Not Connected" (yang berarti *bukan masalah*)
untuk baris yang justru salah. `tests/account-automate-tool-badge.test.ts` mengunci invariant ini.

### 3. Satu reason generik, bukan dua

`postnify_status` hanya **satu kolom** dan `recordConnectionStatuses` tidak menulis detail.
Membedakan "platform beda" dari "handle beda" butuh kolom kedua dan migrasi, untuk perbedaan yang
perbaikannya sama persis.

**`connection_mismatch` ≠ `account_mismatch` yang sudah ada.** Yang lama
(`lib/publication-dispatch.ts`) di-feed `account?.platform` — platform **Akun-nya sendiri** — jadi
artinya "platform baris antrean ≠ platform Akun-nya", bukan hal yang sama. Tidak dipakai ulang di
sini karena diam-diam akan menggabungkan dua fakta berbeda. (Wiring yang salah itu sendiri di luar
cakupan ADR ini.)

### 4. Verifikasi saat MENYAMBUNG, status tetap `unknown`

Route `PUT /api/accounts/[id]/postnify` memanggil `matchesAkun` sebelum menulis, dan menolak dengan
pesan yang menyebut **kedua sisi**:

> Akun ini terdaftar di tool sebagai `threads/@namalain`, bukan `threads/@usernameAkun`

Status **tetap** `'unknown'` setelah link — aturan CONTEXT.md "menyambungkan bukan memverifikasi"
tetap dijaga. Yang diperiksa adalah menolak mapping yang mustahil, bukan mendeklarasikan sambungan
baik.

Engine tidak terjangkau saat menyambung → **502, ditolak**. Menerima mapping yang tidak terverifikasi
persis kegagalan senyap yang ditutup ADR ini; pesannya dibedakan supaya operator tahu ini gangguan
sementara, bukan salah pilih.

`matchesAkun` diekstrak supaya dialog (peringatan client-side) dan route (penolakan server)
memakai **satu definisi**. Dua salinan akan melenceng, dan lenccengnya muncul sebagai "dialog
memperingatkan tapi server menerima".

## ⚠️ Risiko rollout

`.scratch/auto-schedule/findings-postnify-api.md:64-67` mencatat: username di registry **tidak
selalu sama** dengan `profile` di PostNify. Akun TikTok dan Shopee di registry sama-sama literal
`LivouGroup Default`, dan ada handle yang diturunkan dari display name ("Style Cewek Mahal" →
`stylecewekmahal`).

`normalizeUsername` hanya menutup selisih **ejaan** — spasi, `@` di depan, huruf besar. Itu **tidak**
menutup selisih makna.

Konsekuensi: akun yang sekarang "Connected" bisa berubah jadi `mismatch` di sync pertama setelah
deploy, dan `availabilityForRow` akan menolak auto-post untuk mereka.

Yang membuatnya bisa ditanggung:

1. `recordConnectionStatuses` **tidak pernah** menulis `postnifyIntegrationId` — tidak ada data yang
   hancur; tiap perubahan bisa dibalik per-baris lewat dialog.
2. Tidak ada scheduler; sync **tidak jalan sendiri**. **Deploy tidak mengubah status apa pun.**
   Perubahan terjadi saat manusia menekan tombol — jadi ini kejadian yang disupervisi, bukan
   regresi senyap.

### Mitigasi: dry-run duluan

`POST /api/accounts/sync-postnify?dryRun=1` memakai `syncAccountConnections` yang **sama persis** dan
melewati `recordConnectionStatuses`. Bukan implementasi kedua yang bisa melenceng dari yang
sesungguhnya terjadi.

Urutan roll-out:

1. Fuse flag dry-run lebih dulu, dengan aturan ketat di dalamnya.
2. Operator menjalankan dry-run terhadap produksi dan membaca tabelnya.
3. Kalau ada yang berubah: betulkan `accounts.username`, atau pilih ulang integration-nya.
4. Baru kirim perubahan UI.

## Opsi yang ditolak

**Fallback longgar** ("cocok kalau salah satu sisi itu placeholder"). Itu akan melemahkan
aturan secara permanen dan menyembunyikan justru baris yang paling perlu dibereskan. Meng-exempt
`LivouGroup Default` sebagai "bukan handle sungguhan" adalah hal yang sama memakai topi — ia
meng-exempt justru baris yang paling butuh perbaikan.

## Yang TIDAK diputuskan

- **Badge di Workspace** (`auto-schedule-publication.tsx`) sengaja tidak disentuh: itu collapse
  empat-ke-dua yang didokumentasikan, menjawab hanya "apakah ini perlu dilihat?" — dan
  `mismatch` memang perlu dilihat.
- **Siapa menjalankan pemeriksaan berkala.** Penundaan ADR-0035 tetap berlaku.
- **Melarang tautan yang tidak cocok sepenuhnya.** Untuk sementara server menolak; sebuah opsi
  hanya-toleransi-platform masih bisa dipertimbangkan.