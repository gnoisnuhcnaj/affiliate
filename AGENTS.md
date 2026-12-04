# Affiliate LivouGroup — aturan workspace

Bekerja di checkout lokal yang sudah terbuka (Local mode), satu editor/agent penulis pada satu waktu. Jangan membuat worktree, clone kedua, atau remote workspace. Mulai dengan `git status --short --branch`; pertahankan perubahan tracked dan untracked milik user. Jangan pull saat checkout kotor, stage seluruh repo, reset, stash, clean, commit, push, publish atau deploy sebagai bagian onboarding.

Sebelum mengubah kode, baca `CLAUDE.md` dan `.claude/CLAUDE.md` di repo: keduanya tetap sumber aturan project, bukan konfigurasi yang perlu dipindah. Bahasa user/UI: Indonesia; technical terms dan code comments: English. Baca implementasi sebelum edit, pilih perubahan terkecil, TypeScript strict tanpa `any`, dan laporkan bukti dengan `file:line`. Pakai pnpm (`corepack pnpm` bila perlu). Untuk Next.js baca panduan versi terpasang di `node_modules/next/dist/docs/`.

- **DB dan storage:** hanya satu proses boleh membuka `data/pg`. User menjalankan dev server sendiri dan menghentikannya secara graceful; jangan menjalankan test saat dev server aktif. Backup/`data/pg.corrupt-*` bukan cache. Upload lokal pun bisa menulis ke cloud. Jangan reset, seed, atau menggunakan storage/DB produksi sebagai fixture.
- **Produksi dan perangkat:** repo access bukan izin SSH, SQL, deploy, pairing, screenshot atau kontrol HP. Pisahkan izin status, OAuth agent dan persetujuan kontrol lokal. Minta otorisasi baru untuk tindakan tersebut. Build rilis website di hosted CI, bukan laptop/VPS.
- **Privasi:** biarkan file env nyata, raw handoff privat, scratch/screenshots, credential store, backup, data lokal dan riwayat assistant di tempatnya. Jangan membacanya untuk orientasi, mengindeks sengaja, menyalin ke prompt/plugin/MCP, atau mengirimnya ke layanan luar. Untuk nama konfigurasi gunakan `.env.example`.
- **UI:** cek komponen existing, ReUI dulu lalu shadcn. QC di Ego Browser hanya di `Affiliate-QC`, tutup tab QC sendiri; bedakan fixture dari real-device acceptance. Jika tool belum dikonfigurasi, laporkan apa yang belum diverifikasi.
- **Hooks dan delegasi:** hook Claude Code, auto-memory, slash commands, dan approval lama tidak otomatis berlaku di host lain. Pakai review manual bila padanan belum diverifikasi; jangan memberi blanket approval atau meminta agent lain melewati pembatasan.

Untuk sesi pertama sesudah berpindah editor, baca `docs/agents/antigravity-start.md`. Untuk pekerjaan Mobile MCP, baca `docs/research/remote-mobile-mcp-acceptance.md` sebelum menyimpulkan fitur live atau mengulang pengujian perangkat.
