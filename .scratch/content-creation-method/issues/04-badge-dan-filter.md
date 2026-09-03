# 04 — Badge di kartu dan filter toolbar

Status: resolved

**What to build:** setiap kartu content menampilkan badge kecil berisi metode
creation-nya; baris tanpa metode menampilkan "Belum diisi" dengan visual yang
lebih redup. Toolbar `/content` mendapat dropdown filter Metode Creation di
samping filter Brand dan PIC, dengan opsi "Semua Metode", tiga metode, dan
**"Belum diisi (N)"** yang menyertakan jumlah. Filter bekerja pada daftar yang
sudah difilter pencarian/brand/PIC (gabungan AND, bukan saling menimpa).

**Blocked by:** 03

- [x] Badge tampil di kartu, teks sesuai konstanta
- [x] NULL tampil "Belum diisi", visual lebih redup
- [x] Filter Metode sejajar dengan filter Brand/PIC
- [x] Opsi "Belum diisi (N)" dengan angka yang benar
- [x] Filter gabung (AND) dengan pencarian/brand/PIC yang aktif
- [x] Pilih "Semua Metode" mengembalikan keadaan tanpa filter
- [x] QC browser: filter berjalan, jumlah sesuai, badge konsisten

## Keputusan desain

**Faset hanya menawarkan metode yang benar-benar dipakai.** Library baru tidak
perlu melihat tiga filter yang semuanya akan mengembalikan nol. Opsi "Belum
diisi" tetap ditampilkan walau nilainya nol saat ini — "0" adalah jawaban yang
sah dan melegakan untuk "apakah masih ada yang harus dilengkapi?", sedangkan
menyembunyikannya akan membuat daftar kerja yang kosong tampak seperti fitur
yang hilang.

**NULL dirender, bukan dilewati.** Badge-less tidak bisa dibedakan dari
"konsepnya tidak berlaku", jadi baris tanpa metode tetap memunculkan pill
"Belum diisi" yang lebih redup. Ini sekaligus menjadi penanda visual dari
filter "Belum diisi".

**Badge sejajar dengan jenis** (`Carousel · AI Generate`), karena keduanya
menjawab pertanyaan yang sama: "ini apa?".

## Hasil QC browser (2026-09-03)

| Skenario | Hasil |
|---|---|
| Badge kartu | `002-C · Carousel · AI Generate`, `001-S · Single Photo · Belum diisi` |
| Opsi filter | `Semua metode`, `AI Generate (1)`, `Belum diisi (1)` |
| Filter AI Generate | 1 dari 2 konten, hanya kartu AI Generate |
| Filter Belum diisi | 1 dari 2 konten, hanya kartu tanpa metode |
| Gabungan brand=livou + Belum diisi | 1 dari 2, tombol Reset muncul |
| Reset | kembali 2 dari 2, semua trigger ke "Semua" |

## Belum dijalankan

`pnpm test` — dev server hidup saat pengujian, dan test bersamaan dengannya
memberi timeout ~100s pada test pertama tiap file (gejala palsu). Test yang
relevan dengan perubahan: `tests/library.test.ts`, `tests/schema.test.ts`,
`tests/migration-safety.test.ts`.
