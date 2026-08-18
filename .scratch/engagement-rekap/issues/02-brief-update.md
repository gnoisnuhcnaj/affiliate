# 02 — Update hermes-agent-brief: seed keyword, metrik wajib, failure model

Status: resolved

**What to build:** `docs/hermes-agent-brief.md` diperbarui: (a) daftar seed keyword fashion Indonesia (~10-15) sebagai fokus hunting; (b) tegaskan wajib lapor `targetSnapshot.metrics` saat detik posting; (c) failure model baru: lapor `failed` hanya bila ada blocker nyata, alasan jelas, dan upload screenshot via `POST /api/agent/tasks/{taskId}/screenshot` sebelum lapor failed.

**Blocked by:** 01 (endpoint screenshot harus ada dulu sebelum dirujuk brief)

- [ ] Draft seed keyword fashion Indonesia masuk brief
- [ ] Kewajiban targetSnapshot.metrics tertulis eksplisit
- [ ] Failure model (blocker + alasan + screenshot) tertulis dengan urutan langkah
