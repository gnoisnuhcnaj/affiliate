# 04 — Simpan kunci mesin di aplikasi, bukan hanya di env

**What to build:** Kunci API mesin disimpan terenkripsi di `app_settings` dengan kunci
`engine_api_key:<providerId>`, memakai `lib/crypto.ts` yang sudah ada. Admin bisa memasang dan
mengganti kunci dari dialog — tanpa akses server.

Alasannya langsung: kunci PostNify **kedaluwarsa pada 2026-10-03**, dan satu-satunya cara
memperbaikinya saat ini adalah mengedit `.env` lalu restart. Itu sebab fitur ini ada.

**Blocked by:** 01

**Status:** superseded (2026-12-24) — ADR-0035/0036, nama jadi automate-tools

- [ ] `lib/engines/credentials.ts` mengikuti pola `lib/settings.ts` (`onConflictDoUpdate`)
- [ ] Urutan baca **DB → env**; env kedua supaya deployment yang belum pernah menyentuh UI tidak
      berubah apa pun
- [ ] Nilai di `app_settings` adalah ciphertext `v1:...` — test menegaskan baris mentah tidak
      mengandung kunci
- [ ] Route tulis `requireRole('admin')`; `CREDENTIALS_SECRET` kosong →
      `credentialsUnavailableResponse()` (503), persis seperti `POST /api/accounts` untuk password
- [ ] **Jalur baca tidak pernah melempar** — `resolveEngineCredential` mengembalikan `null`, bukan
      throw, supaya env fallback tetap jalan dan halaman yang tidak butuh kunci tidak ikut mati
- [ ] Tidak ada route yang mengembalikan kunci; hanya `{ configured, source: 'app' | 'env' | null }`
- [ ] `logActivity(..., 'engine_api_key_updated', { providerId, source })` — event, bukan nilai
- [ ] Dialog menyatakan bahwa kunci ini memakai `CREDENTIALS_SECRET` yang **sama** dengan password
      registry, jadi menghilangkannya membuat keduanya tidak terbaca

## Bentuk yang ditolak

Base URL tidak punya key sendiri di v1 — `POSTNIFY_API_URL` sudah menutup kebutuhan self-hosting,
dan kunci kedua untuk deployment hipotetis adalah keputusan yang harus diambil saat ada yang
benar-benar mendeploy, bukan sekarang.

## Comments

- 2026-12-24: kunci terenkripsi di `lib/automate-tools/credentials.ts` (ADR-0036). Dicocokkan dengan kode; kriteria di atas tidak diuji ulang satu per satu.
