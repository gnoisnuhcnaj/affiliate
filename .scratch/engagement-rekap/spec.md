# Spec: Rekap Engagement Agent & Tracker Redesign (engagement-rekap)

Sumber: grilling session dengan user, 2026-08-18. Keputusan domain tercatat di ADR-0002 dan CONTEXT.md (istilah **Blocker**, **Failure Screenshot**).

## Konteks

Hermes agent akan berjalan di Mac kantor, mengeksplorasi Threads (konteks fashion Indonesia), menemukan postingan ramai, lalu komentar affiliate di sana. Pipa rekapnya sudah ada end-to-end (hunts → generateTasks → task → postings + targetSnapshot). Iterasi ini memperkuat pipa itu dan merapikan Posting Tracker.

## Yang diputuskan

1. **Deliverable iterasi ini** (bukan bangun ulang pipa):
   - Update `docs/hermes-agent-brief.md`: seed keyword fashion Indonesia (~10-15), wajib lapor `targetSnapshot.metrics` saat detik posting, model failure blocker + screenshot.
   - Tracker redesign (semua shadcn/ui): filter ke paling atas, hapus wording tidak menarik, rapikan naming, kartu statistik + chart (komentar per hari), kartu kanban lebih informatif, side panel kanban (Sheet kanan, sudah ada) diperkaya.
   - Model failure dengan screenshot: kolom baru `tasks.failure_screenshot` + endpoint upload baru untuk agent.
2. **Model failure**: agent lapor `failed` hanya bila ada **blocker** nyata (challenge/CAPTCHA, rate limit, sesi login habis, error teknis). Alasan wajib jelas + screenshot kondisi blocker. Tidak ada kode `post not found` terpisah — post dihapus adalah salah satu bentuk blocker. Tanpa screenshot, laporan gagal tetap diterima tetapi dianggap kurang lengkap (bahan training).
3. **API tetap REST** — MCP ditunda.

## Yang ditunda (fase berikutnya)

- Pencatatan like/repost warm-up → fase training behaviour agent.
- Halaman training (evaluasi post bagus/jelek, manajemen seed) → halaman terpisah.
- Custom task assignment (agent pilih koleksi sendiri) → diskusi terpisah.
- Budget/pacing anti-ban per aksi → fase training behaviour.

## Desain teknis

### Screenshot failure (tiket 01)

- Migration aditif: `tasks.failure_screenshot` (text, nullable) — filename di object storage.
- Endpoint baru `POST /api/agent/tasks/{taskId}/screenshot` (multipart/form-data): simpan screenshot ke storage, tulis filename ke task (hanya valid saat task `assigned`). Endpoint `POST /api/agent/tasks/{taskId}/failed` tetap JSON `{reason}` — tidak berubah, backward-compatible. Urutan agent: upload screenshot dulu, baru lapor failed.
- Tanpa storage terkonfigurasi → 503 (konsisten dengan pola foto).

### Brief update (tiket 02)

- Seed keyword fashion Indonesia (draft, bisa dikoreksi user).
- Wajibkan `targetSnapshot.metrics` saat detik posting.
- Failure model: blocker + alasan jelas + screenshot via endpoint baru.

### Tracker redesign (tiket 03 & 04)

- Layout: filter (koleksi, akun, tanggal) pindah ke blok paling atas; kartu statistik + chart di bawahnya; wording kartu dirapikan.
- Chart: komentar per hari (shadcn `chart`), rentang mengikuti filter tanggal bila ada.
- Kanban: kartu lebih informatif (waktu, koleksi, caption, metrik); Sheet kanan detail diperkaya (snapshot target + metrik + link).
