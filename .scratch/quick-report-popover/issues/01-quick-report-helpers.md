# 01 — Helper Quick Report (lib/quick-report.ts)

**What to build:** Logika inti laporan multi-section sebagai helper murni di `lib/` — validasi semua section (platform unik per section, akun wajib & tidak kembar antar-section, Link Upload wajib + cocok platform via detectPlatform, tanggal ≤ hari ini, brand-lock TikTok) dan orkestrasi submit berurutan N panggilan POST /api/unggahan (stop di error pertama, hasil per baris). Dikerjakan TDD di seam yang sudah disetujui; belum ada UI.

**Blocked by:** None — can start immediately.

**Status:** resolved

- [ ] `validateQuickReportSections` menolak: platform ganda, akun kosong/kembar antar-section, link kosong, link yang platform-nya tidak cocok (detectPlatform), tanggal masa depan, brand-lock TikTok
- [ ] `validateQuickReportSections` menerima kombinasi valid (mis. 2 platform beda akun, backdate)
- [ ] `submitQuickReport` memanggil POST berurutan per section, stop di error pertama, mengembalikan hasil per baris (fetcher di-inject)
- [ ] Test pola prior art: unggahan-brand-lock.test.ts / unggahan.test.ts
- [ ] `pnpm test` hijau

## Comments

- Ekspor juga tipe section yang dipakai komponen UI (tiket 02) dari sini — satu sumber bentuk data.
