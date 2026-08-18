# 01 — Screenshot failure: skema, endpoint upload, tes

Status: resolved

**What to build:** agent bisa melampirkan screenshot blocker saat melaporkan task gagal. Skema mendapat migration aditif: kolom `tasks.failure_screenshot` (text, nullable). Endpoint baru `POST /api/agent/tasks/{taskId}/screenshot` (multipart/form-data, auth agent) menyimpan screenshot ke object storage dan menulis filename ke task — valid hanya saat task `assigned`. Endpoint `failed` yang sudah ada tidak berubah (backward-compatible). Perilaku teruji di seam API (pola `api-postings.test.ts`).

**Blocked by:** None — can start immediately

- [ ] Migration baru murni aditif dan `drizzle-kit check` tetap lolos
- [ ] `POST /api/agent/tasks/{taskId}/screenshot` menerima file, simpan ke storage, tulis filename
- [ ] Upload ditolak (409) bila task tidak `assigned`
- [ ] Tanpa storage terkonfigurasi → 503
- [ ] Endpoint `failed` tidak berubah — tetap terima `{reason}` saja
- [ ] Tes API baru hijau
