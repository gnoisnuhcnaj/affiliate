# Quick Report dihapus; pencatatan TikTok satu jalur

Tanggal: 2026-09-29
Status: diterima
Supersedes: ADR-0019, ADR-0020 (keduanya mengatur Quick Report)

## Konteks

Quick Report (ADR-0019) adalah form di halaman `/content` untuk mencatat
Unggahan TikTok yang sudah tayang. Pada 2026-09-26 sudah dikunci ke satu
platform (`tiktok`), lalu judulnya diubah pada ADR-0020.

Panel Platform di halaman yang sama sudah menyediakan tindakan yang persis
sama: baris TikTok → Post → Manual, membuka `TiktokBackfillDialog`. Jadi
satu tindakan punya **dua permukaan** yang berbeda bentuk, di halaman yang
sama, untuk platform yang sama.

Masalahnya baru terasa ketika keranjang TikTok ditambahkan (req 2026-09-29).
Keranjang diisi beberapa HARI setelah unggahan, jadi harus bisa ditandai
bertahap. `TiktokBackfillDialog` punya tempat untuk itu; Quick Report tidak
pernah punya kolom keranjang sama sekali — sehingga unggahan yang dicatat
melalui sana **tidak mungkin** membawa atestasi apa pun, betapapun lengkapnya
staff itu mengisi. Itu bukan sekadar dua jalan ke satu tujuan: satu jalannya
kehilangan informasi yang jadi alasan fitur ini ada.

## Keputusan

**Quick Report dihapus.** Perekaman Unggahan TikTok punya satu jalur: panel
Platform (`/content` → pilih Content → tab Auto Schedule → baris TikTok →
Post → Manual).

Berkas yang dihapus:

- `components/quick-report-popover.tsx` (komponen)
- `lib/quick-report.ts` (validasi + submit)
- `tests/quick-report.test.ts`
- `keepOpenDuringFocusHandoff` di `lib/dismiss-guard.ts` — hanya Quick Report
  yang memakainya. `keepOpenDuringRadixDropdown` **tetap** (dipakai drawer &
  carousel).

`POST /api/unggahan` **tetap hidup** — `NewUnggahanDialog` masih memakainya
untuk membuat Unggahan, dan jalur backfill TikTok memakai `createUnggahan`
secara langsung.

## Konsekuensi

- Operator yang biasa memakai Quick Report harus lewat panel Platform: pilih
  Content-nya dulu, lalu Post → Manual. Tiga klik, dan panel Platform punya
  informasi yang tidak dimiliki form ini.
- Kolom keranjang yang sempat ditambahkan di Quick Report ikut hilang.
  Penandaan keranjang sekarang hanya di **Edit Unggahan** di `/uploaded` —
  dan itu memang tempat yang tepat: keranjang itu tugas susulan, bukan
  bagian dari mencatat unggahan.
- Tidak ada perubahan skema. Quick Report tidak pernah punya kolom sendiri;
  ia hanya memanggil `POST /api/unggahan`.
- ADR-0019 dan ADR-0020 tidak dihapus. Keduanya sahih saat ditulis; ADR ini
  yang mengubah keadaan. Mengrewrite catatan lama akan menghapus alasan
  판단 itu dibuat.

## Yang TIDAK dihapus

`NewUnggahanDialog` (Edit Unggahan di `/uploaded`) tetap hidup dan kini
memegang seksi **Keranjang TikTok** — satu-satunya tempat penandaan keranjang
setelah upload.

## Alternatif yang ditolak

- **Menyamakan Quick Report dengan dialog Panel** (pakai komponen yang sama).
  Dua pintu ke satu ruangan tetap dua pintu, dan pintu kedua tetap tidak
  punya tempat untuk keranjang.
- **Menyisakan Quick Report hanya untuk produk tanpa publikasi TikTok.**
  Tidak ada produk seperti itu — platformnya sudah terkunci satu sebelum
  ADR ini ditulis.
- **Menyembunyikannya di balik flag.** Tidak ada kebutuhan yang belum
  terpenuhi; itu hanya menambah permukaan yang harus dirawat.
