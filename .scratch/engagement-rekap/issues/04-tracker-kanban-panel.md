# 04 — Tracker kanban: kartu lebih informatif + side panel diperkaya

Status: resolved

**What to build:** Kartu kanban dibuat lebih informatif (waktu relatif, koleksi, caption singkat, metrik snapshot satu baris), dan Sheet kanan (side panel, sudah ada di `tracker-kanban.tsx`) diperkaya isinya: header waktu + akun, snapshot postingan target (author, isi, metrik saat komentar diposting), koleksi, caption lengkap, tombol buka postingan & lihat komentar. Semua komponen shadcn/ui.

**Blocked by:** 03 (layout dirapikan dulu agar konsisten)

- [x] Kartu kanban menampilkan waktu, koleksi, caption, metrik
- [x] Side panel (Sheet kanan) menampilkan snapshot target + metrik + link
- [x] Semua komponen dari shadcn/ui

## Comments

- 2026-08-18: saat implementasi, ternyata `tracker-kanban.tsx` sudah memenuhi semua checklist — kartu kanban sudah menampilkan waktu (timeAgo), badge koleksi, caption (line-clamp-2), metrik satu baris; Sheet kanan sudah menampilkan snapshot target (author, isi, metrik "saat komentar diposting"), badge koleksi, caption lengkap, tombol "Buka postingan" & "Lihat komentar". Tidak ada perubahan kode untuk tiket ini — dicek dan dinyatakan resolved.
