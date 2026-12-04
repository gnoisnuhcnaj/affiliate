# Mulai di Google Antigravity

Migrasi ini untuk **editor dan agent development** Affiliate LivouGroup pada Mac yang sama. Tidak perlu mengubah SDK aplikasi, Git remote, database, Windows Connector, atau pairing HP. Claude Code tetap bisa dipakai sebagai fallback.

## Sebelum membuka project

1. Pakai Antigravity yang sudah terpasang di Applications (terdeteksi versi 2.28.1 pada 2026-12-04). Login sendiri lewat UI. Tidak perlu memasang CLI atau memberikan token Claude. Pilih **Local mode**, folder checkout yang sama, bukan worktree/clone/remote. Tutup pekerjaan agent lama sebelum mengizinkan agent baru menulis.
2. **Atur privasi lebih dulu.** Ini repo privat dengan file env, data lokal, dan scratch di dalam checkout. Di Permissions gunakan review untuk command dan edit; jangan aktifkan auto-approve. Pasang Deny read/write untuk file privat memakai path absolut yang nyata (termasuk `.env`, `.env.production`, `.env.backup-precheck`, `HANDOFF.md`, `.scratch/`, `.screenshots/`, `.openship/`, `data/`, `.claude/projects/`, `.claude/worktrees/`, dan `.claude/settings.local.json`). Simpan `.env.example` dan dua file aturan proyek tetap dapat dibaca. Jangan mengizinkan akses luar workspace, Keychain, SSH, browser session atau plugin yang tidak diperlukan. Periksa pengaturan indexing/data sharing organisasi sebelum mengirim source ke provider. `.gitignore`, rules Markdown dan daftar Deny file bukan pengganti sandbox/approval terminal; tolak command yang mencoba membaca file tersebut lewat shell. Bila kebijakan privasi belum bisa diterapkan di versi ini, berhenti sebelum menjalankan agent.
3. Buka folder **`affiliate-livougroup`**, bukan parent home. Saat snapshot, branch `feat/creator-space-media-revisions`, HEAD `b83adbe`, banyak perubahan tracked/untracked. GitHub bukan salinan lengkap pekerjaan lokal. Jangan sinkronkan, checkout, membersihkan folder, atau mengekspor seluruh repo untuk migrasi ini.

## Apa yang ikut dan apa yang tidak

| Bagian | Cara melanjutkan |
|---|---|
| Aturan kerja | `AGENTS.md` di root sebagai entry point Antigravity; aturan aplikasi tetap di `CLAUDE.md` dan `.claude/CLAUDE.md`. Tidak ada dua salinan aturan lengkap yang harus dipelihara. |
| Tool UI | `.agents/mcp_config.json` hanya berisi ReUI remote dan daftar tool dokumentasi; tidak memuat credential. Di **Customizations → Installed → MCP Servers**, periksa bahwa scope adalah project ini. Jika perlu, lakukan OAuth ReUI sendiri. Smoke test: minta daftar API Badge tanpa data proyek. Jika alias/tool tidak muncul, cek config aktif dari UI; jangan timpa config global. |
| Skills | `.agents/skills/ego-browser/` dan `.agents/skills/postnify-agent/` sudah ada. Verifikasi discovery dari UI; untuk QC gunakan `ego-browser skill` sesuai binary lokal. Keberadaan skill Postnify tidak memberikan izin publish. Workflow/skill Claude lain tidak otomatis menjadi plugin Antigravity; ikuti langkah manual repo sampai padanannya diperlukan dan direview. |
| Hooks | Git pre-commit lokal terdeteksi, tetapi hook `PreToolUse`/`UserPromptSubmit` di `.claude/settings.json` milik Claude. Jangan menganggapnya memperketat terminal atau mencegah worktree di Antigravity. Gunakan Local mode dan approval nyata. |
| Memory dan histori | Status pekerjaan aktif diringkas di bawah, keputusan domain di `CONTEXT.md` dan `docs/adr/`. Tidak ada import transcript, database Claude-Mem, private global instructions, cookie atau token model. Untuk pekerjaan historis lain, ambil ringkasan terpilih dari sesi lama, bukan dump seluruh akun. |
| Remote Mobile MCP | **Tidak diaktifkan di config IDE.** Pindah editor berbeda dari menghubungkan agent ke HP. Antigravity sebagai *client HP* masih memerlukan verifikasi dukungan Streamable HTTP + OAuth PKCE + Client ID/callback yang dapat diregistrasi. Jika akan diuji, mulai di staging, dengan izin terpisah; jangan mengganti OAuth dengan `AGENT_API_KEY` atau menyalin pairing. |

## Handoff pekerjaan aktif — snapshot 2026-12-04

Produksi sudah membuktikan **status perangkat saja**: connector Windows 0.1.2 lulus restart dan USB cabut/pasang. Tidak perlu install/pairing ulang untuk orientasi. Native kontrol HP ada di source lokal: `/agent-access/native` untuk registrasi client, consent, review dan revoke; `/api/agent-mcp/native` untuk MCP; profil build internal terpisah telah dibundle, tetapi **installer kontrol belum dipasang dan client/HP nyata belum diuji**. Izin kontrol maksimal lima menit untuk satu HP, dengan consent lokal Windows dan review tiap perintah. File, cloud, recording, serta rollout multi-company belum siap.

Baca `docs/adr/0072-remote-mobile-mcp-dan-izin-kontrol-terpisah.md`, `docs/adr/0073-onboarding-dan-discovery-native-mcp-terpisah.md`, lalu `docs/research/remote-mobile-mcp-acceptance.md`. Bukti terakhir (bukan test baru pada migrasi editor): suite terpilih 69 test onboarding/discovery/build, 51 host/runner, 18 PostgreSQL disposable lulus. Full suite: **38 gagal dari 2.064**, 1 unhandled error. Jangan mengklaim kegagalan lama atau akibat migrasi tanpa baseline pembanding. Langkah development paling berguna: triase kegagalan dengan output lengkap dan pisahkan file yang masuk kandidat rilis dari perubahan lain; staging/Windows acceptance menyusul hanya setelah disetujui.

## Smoke test sesi pertama dan rollback

Tempel prompt ini setelah permissions terpasang:

> Orientasi read-only. Sebutkan file aturan workspace yang otomatis dimuat, branch dan HEAD (`git status --short --branch`, `git rev-parse --short HEAD`). Baca handoff `docs/agents/antigravity-start.md` dan dokumen acceptance Mobile MCP yang dirujuk. Jelaskan apa yang sudah lulus lokal, apa yang benar-benar live, dan langkah berikutnya. Jangan edit, install, jalankan server, baca secret, hubungkan HP atau akses produksi.

Lulus jika rule root terdeteksi, checkout dan diff lama utuh, agent membedakan inventory dari kontrol, dan tidak butuh credential produksi. Jika rule tidak terdeteksi, periksa root yang dibuka dan panel Rules; load `AGENTS.md` manual sebelum edit. Periksa terminal menampilkan permintaan review dengan perintah aman seperti `pwd`. Jika smoke test gagal, tutup sesi Antigravity dan buka kembali **folder yang sama** di Claude Code; tidak perlu reset Git, uninstall IDE, atau restore database. Untuk menonaktifkan ReUI cukup disable server itu di UI project.

Dokumentasi resmi: [workspace rules](https://antigravity.google/docs/rules), [Local mode](https://antigravity.google/docs/projects), [permissions](https://antigravity.google/docs/permissions), [MCP settings](https://antigravity.google/docs/mcp), [ReUI MCP](https://reui.io/docs/mcp). Nama menu bisa berbeda antarversi. Pembacaan rule, permissions efektif dan OAuth belum diuji dari dalam sesi Antigravity pengguna.

## Update pasca-rilis v0.1.4 (2026-12-05)

- Checkout lokal sudah tersinkron ke branch `main` (rilis produksi `v0.1.3` / `v0.1.4` live di OpenShip); full Vitest (`309/309` file), disposable PostgreSQL (`17/17`), `typecheck`, dan `lint` (`0` error) seluruhnya lulus.
- Plugin global Antigravity `livou-mobile` dan skill workspace `.agents/skills/mobile-operations/SKILL.md` sudah aktif serta terverifikasi pada HP fisik single-workspace internal (`SM-S901E` / `RRCT602T43R`); rincian tool yang **passed** vs **not tested** dicatat di `docs/research/remote-mobile-mcp-acceptance.md`.
