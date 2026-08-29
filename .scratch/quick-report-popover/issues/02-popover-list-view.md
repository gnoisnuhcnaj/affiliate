# 02 — Popover Quick Report + dropdown Aksi di list view

**What to build:** Komponen popover Quick Report (shadcn Popover w-96 + ScrollArea) multi-section — platform-first, satu section per platform, tombol "＋ Tambah Platform"; per section: Select Akun (difilter platform, akun terpakai section lain = FieldError merah), Link Upload wajib dengan FieldError kalau detectPlatform tidak cocok, Produk multi-select terbatas produk unggulan Content dengan Produk Utama pre-selected (brand-lock TikTok per section), tanggal default hari ini (backdate boleh, masa depan ditolak); PIC global prefill dari Content → user login. Validasi ala repo: tombol submit tidak disabled karena field kosong — flag `attempted` lalu FieldError; disabled hanya saat in-flight. Submit sequential POST (hasil per baris via toast), popover tertutup hanya saat sukses penuh. Di list view, kolom Aksi jadi dropdown "⋯" (Edit / Quick Report / Auto Schedule disabled "Segera hadir"). Browser QC ego-browser di task space Affiliate-QC (DOM assertions, tutup semua tab).

**Blocked by:** 01 — Helper Quick Report.

**Status:** resolved

- [x] Popover multi-section terbuka dari kolom Aksi list view, anchor ke tombolnya
- [x] Platform-first: pilih platform per section; akun difilter platform; akun kembar antar-section = error merah
- [x] Link upload wajib + mismatch platform = FieldError merah (setelah attempted)
- [x] Produk Utama pre-selected; brand-lock TikTok per section
- [x] Tanggal: default hari ini, backdate boleh, masa depan = error
- [x] PIC global prefill benar; submit membuat N baris di /upload; gagal per baris terlapor; popover tetap terbuka saat gagal
- [x] Dropdown ⋯: Edit membuka drawer edit; Quick Report membuka popover; Auto Schedule disabled + tooltip "Segera hadir"
- [x] Dialog Quick Report lama tidak lagi dirender dari list view
- [x] Browser QC selesai, semua tab Affiliate-QC ditutup

## Comments

- QC 2-section submit awal gagal: server menolak PIC karena fallback `/api/auth/identity` di dev mengembalikan member sintetis `dev` yang bukan baris `team_members` sungguhan → fallback kini hanya dipakai kalau id-nya ada di daftar member aktif; PIC basi (member diarsipkan) juga dibuang.
- QC menemukan bug tampilan: FieldError hanya digerakkan cek "kosong", sementara `validateQuickReportSections` menolak tanggal masa depan/akun kembar/brand-lock secara diam-diam (submit keblokir tanpa pesan). Fix: validasi di-derive ulang saat render (`attempted`), pesan per-field dari `sectionErrors` — tanggal masa depan kini menampilkan "Tanggal masa depan bukan wilayah Quick Report — gunakan Auto Schedule."
- Bukti QC (API readback): submit 2-section → 2 baris (shopee/Asiong + tiktok/LivouGroup Default) PIC sama; backdate 2026-08-28 tersimpan; tanggal masa depan ditolak tanpa POST; toast "2 unggahan tercatat di /Upload" + popover tertutup saat sukses, tetap terbuka + FieldError saat gagal.

