# Spec: Kanban View — Posting Tracker (feat/tracker-detail)

Sumber: grilling session dengan user, 2026-08-16 (lanjutan spec utama di spec.md).

## Ringkasan

Selain table view, halaman Posting Tracker punya **kanban view**: satu kolom vertikal per akun Threads kita; ke bawahnya card per komentar yang sudah tersebar.

## Keputusan desain

1. **Pergantian view**: shadcn `Tabs` (Table ↔ Kanban) di atas area konten. Pilihan view di URL param `view` (`?view=kanban`); tanpa param = tabel (default). Konsisten dengan pola filter URL yang sudah ada.
2. **Kolom** = satu akun Threads kita (tabel `accounts`):
   - Semua akun ditampilkan (aktif + paused); akun paused diberi badge.
   - Urutan kolom = urutan data akun.
   - Header kolom: `@username` + jumlah total postingnya.
   - Akun tanpa posting tetap tampil sebagai kolom dengan empty state.
3. **Card** (satu card = satu posting/komentar):
   - Urutan: terbaru di atas.
   - Isi ringkas: waktu relatif (mis. "2 jam lalu"), caption 2 baris (line-clamp), badge koleksi, metrik snapshot satu baris, link komentar.
4. **Interaksi card**: klik → shadcn `Sheet` dengan urutan isi:
   1. Header: waktu posting lengkap (id-ID) + akun yang posting
   2. Postingan target: `@author`, isi postingan lengkap, metrik snapshot + keterangan "saat komentar diposting (<waktu>)"
   3. Badge koleksi
   4. Caption komentar lengkap (tidak di-clamp)
   5. Tombol "Buka postingan" & "Lihat komentar" (buka tab baru)
5. **Filter**:
   - Chip koleksi & tanggal berlaku di kedua view.
   - Tanggal **auto-apply** saat dipilih (tanpa tombol submit; komponen client kecil).
   - Chip akun **hanya di view tabel** (di kanban kolom sudah per akun — redundan).
6. **Elemen halaman per view**:
   - Kanban: kartu statistik + filter + board. Seksi "Task gagal terbaru" **tidak tampil** di kanban.
   - Tabel: tidak berubah (statistik + filter + tabel + task gagal).
7. **Layout**: kolom lebar tetap (~320px), tinggi kolom mengikuti konten, board scroll horizontal bila akun banyak.

## Implementasi

- Server component page menyiapkan data; `TrackerKanban` **client component** (state card aktif + Sheet — penyimpangan dari draft awal "server + client minimal", disetujui karena setara secara perilaku dan jauh lebih sederhana).
- Client component lain: date-filter auto-apply.
- UI 100% komponen shadcn/ui native (Card, Tabs, Sheet, Badge, Button).

## Di luar scope

- Drag & drop antar kolom (kolom adalah pengelompokan read-only).
- Virtualisasi / pagination (volume masih kecil).
