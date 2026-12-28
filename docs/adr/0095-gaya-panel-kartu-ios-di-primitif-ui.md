# ADR-0095: Gaya Panel Kartu iOS Ditaruh di Primitif UI

Tanggal: 2026-12-25
Status: diterima

## Konteks

Panel Register Content disetujui dengan gaya Pengaturan iOS: kartu membulat, nama di kiri dan nilai di kanan, tombol tutup bulat, bar atas transparan, tombol simpan mengambang. User meminta gaya itu dipakai di semua panel. Menyalin kelas ke setiap form akan membuat panel berikutnya cepat berbeda lagi.

## Keputusan

1. **Kerangka ada di primitif** `components/ui/{dialog,sheet,drawer,alert-dialog,select,dropdown-menu,popover,combobox}.tsx`. Pemanggil cukup memakai `DialogHeader`/`SheetHeader` dan `DialogFooter`; tombol tutup menempel di header. Header `sr-only` mengembalikan tombol tutup ke sudut panel.
2. **Baris form ada di `components/settings-form.css`.** Setiap `FieldGroup` di dalam overlay otomatis menjadi satu kartu. Field dengan satu kontrol pendek menjadi satu baris; textarea, daftar, dan blok khusus bertumpuk di bawah label.
3. **Tiga kelas pengatur:** `settings-form` untuk panel di luar overlay (misalnya Workspace), `settings-plain` untuk `FieldGroup` yang tidak boleh menjadi kartu, dan `settings-value` untuk nilai yang terdiri dari beberapa kontrol.
4. **Kartu yang bukan form** memakai konstanta di `lib/settings-list-styles.ts`, misalnya `SETTINGS_BLOCK`.
5. **Fokus awal** melewati tombol tutup dan jatuh ke kontrol pertama (`lib/panel-focus.ts`).

Cakupannya dialog, panel samping, drawer, konfirmasi, dan menu. Halaman tabel, login, dan `/agent-access` tidak berubah.

Pembaruan ADR-0108 (2026-12-28): tombol tutup pindah ke kanan header, dan dropdown selebar isinya.

## Konsekuensi

- Form baru di dalam overlay mendapat gaya ini tanpa kelas tambahan.
- CSS form sengaja tidak memakai layer supaya menang atas utilitas ukuran bawaan. Pengecualian per kontrol memakai `!`.
- Memasang ulang primitif shadcn/ReUI dengan overwrite menghapus gaya ini.
