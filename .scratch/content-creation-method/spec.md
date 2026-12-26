# Metode Creation pada Content

Status: resolved (2026-12-24)

Setiap item di library `/content` membawa **metode creation** — bagaimana aset
itu dibuat: `AI Generate`, `Re-edit Asset`, atau `Self Shoot`.

## Mengapa

Operator perlu membedakan aset hasil AI dari hasil syuting sendiri dan dari
re-edit aset lama, untuk evaluasi dan pelaporan. Saat ini tidak ada field yang
menyimpan ini, jadi satu-satunya cara mengetahuinya adalah mengingat-ingat.

## Keputusan

| Aspek | Keputusan |
|---|---|
| Nilai | `ai_generate`, `re_edit_asset`, `self_shoot` — konstanta di `lib/photos.ts`, labelnya `AI Generate`, `Re-edit Asset`, `Self Shoot` |
| Kolom | `contents.creation_method`, **nullable** |
| Wajib | Saat **POST** (upload baru) dan saat **PATCH menyentuh field itu**. Bukan constraint DB |
| Data lama | **Dibiarkan NULL, tidak di-backfill** — metode aset lama tidak diketahui, mengarangnya akan menghasilkan data keliru |
| Input | Dropdown di form + New Content **dan** bisa diubah di panel edit content |
| Tampilan | Badge di kartu content; NULL tampil "Belum diisi" |
| Filter | Dropdown di toolbar `/content`, termasuk opsi **"Belum diisi"** beserta jumlahnya |

## Kenapa nullable padahal wajib

Kewajiban ditegakkan di **batas request**, bukan di skema. Alasannya:

- Baris lama tidak bisa diisi tanpa menebak; `NOT NULL` akan memaksa backfill
  yang mengarang data historis.
- Constraint `NOT NULL` tidak bisa membedakan "baris warisan" dari "baris baru
  yang lupa diisi" — keduanya akan gagal sama-sama.
- Operator butuh melihat mana yang belum lengkap. Opsi filter "Belum diisi"
  justru jadi daftar kerja; kalau kolom `NOT NULL`, daftar itu mustahil ada.

Jadi: API menolak metode kosong pada pembuatan, tetapi pembaca tetap tahan
terhadap NULL.

## Batasan

- Menghapus metode tidak didukung — PATCH menolak string kosong. Sekali terisi,
  nilainya diganti, bukan dikosongkan.
- Tidak ada riwayat perubahan metode (satu kolom, overwrite).

## Comments

- 2026-12-24: semua tiket (01–04) selesai. Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
