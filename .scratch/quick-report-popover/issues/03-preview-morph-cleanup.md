# 03 — Preview morph buttons + hapus dialog lama (satu form, satu kebenaran)

**What to build:** Baris tombol di kanan-atas preview morph (sejajar dari atas): Quick Report membuka popover yang sama (tiket 02) anchor ke tombolnya, di kiri tombol X; di sampingnya Auto Schedule (disabled + tooltip "Segera hadir"). Hapus tombol Quick Report di footer drawer edit (footer jadi Tutup / Hapus). Hapus komponen dialog Quick Report lama beserta seluruh pemakaiannya — semua entry point kini memakai popover baru. QC visual tabrakan tombol vs X di layar sempit.

**Blocked by:** 02 — Popover list view.

**Status:** resolved

- [x] Tombol Quick Report + Auto Schedule muncul kanan-atas preview morph, Quick Report di kiri X
- [x] Popover dari morph berfungsi sama (submit → baris Unggahan)
- [x] Tombol Quick Report hilang dari footer drawer edit
- [x] Komponen dialog lama terhapus, tidak ada referensi tersisa (grep bersih)
- [x] Browser QC selesai, semua tab Affiliate-QC ditutup

## Comments

- Baris aksi hidup di `CarouselBody` (dipakai shell Radix & morph sekaligus): [Quick Report][Auto Schedule][X] berbagi inset 24px kartu, gaya glass iOS sama dengan X.
- Tooltip Auto Schedule pada Button `disabled` butuh wrapper `<span>`: disabled button = `pointer-events:none`, TooltipTrigger asChild langsung tidak pernah menerima hover (ketemu saat QC, verifikasi via CDP hover trusted).
- QC overlap bounding-box di viewport 390px & 320px: tidak ada tabrakan [QR][AS][X], semua di dalam viewport.
- Submit dari popover morph terbukti end-to-end: toast "1 unggahan tercatat di /Upload" + readback API baris baru.

