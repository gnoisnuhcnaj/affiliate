# MCP server stateless di dalam app untuk Hermes

Tanggal: 2026-08-25
Status: diterima

## Konteks

Hermes agent mengonsumsi dashboard lewat REST API agent (7 endpoint di `app/api/agent/*`, Bearer
`AGENT_API_KEY`, spesifikasi di `docs/openapi.json`). Kebutuhan baru: antarmuka **MCP** agar Hermes
(bila runtime-nya mendukung) bisa memakai tools yang sama sebagai MCP tools, plus akses baca konten
gallery. Scope disepakati operator: baca konten (`/content`) boleh, tulis HANYA siklus posting-tracker;
master data tidak diekspos.

Kendala deployment: VPS via openship tanpa presedens koneksi streaming (SSE/WebSocket belum pernah
dipakai di stack ini), dan app berjalan sebagai satu proses Next.js produksi.

## Keputusan

1. **Endpoint MCP hidup di dalam app**: `POST /api/mcp` menggunakan
   `@modelcontextprotocol/sdk` 1.30.0 (pinned exact; versi terbaru 1.x saat implementasi). Tidak ada
   proses kedua — deploy tetap satu app.
2. **Stateless JSON-only**: `WebStandardStreamableHTTPServerTransport` dengan `sessionIdGenerator:
   undefined` + `enableJsonResponse: true`. Satu POST = satu respons JSON polos, tanpa SSE dan tanpa
   session state — aman terhadap perilaku proxy openship. Server + transport dibangun **per request**
   (SDK melempar error bila transport stateless dipakai ulang).
3. **Low-level `Server` class + JSON Schema murni** (bukan `McpServer.registerTool` + zod): gaya
   validasi repo adalah parser imperatif, bukan zod; dan kita butuh string error REST persis sebagai
   hasil `isError` tool. Ini juga menghindari dual-version zod.
4. **Satu jalur validasi bersama REST**: parser inline di body route `postings` & `hunts` diekstrak ke
   `lib/api-inputs.ts` (`parsePostingsInput`, `parseHuntsInput`, `parseFailReason`) — port statement-
   per-statement. REST dan MCP kini memvalidasi lewat kode yang sama. Perilaku REST byte-identical,
   termasuk normalisasi `postedAt`→UTC ISO pada postings (kontrak kuota harian WIB) dan quirk hunts
   yang sengaja mem-pass-through `postedAt` mentah (perilaku historis; jangan "diperbaiki" diam-diam).
5. **Scope tool**: 7 write tools mirror operasi REST (heartbeat, fetchTasks, claimTask,
   attachFailureScreenshot base64, failTask, reportPosting, reportHunt) + 2 read-only baru
   (`listContentPhotos`, `getTrackerSummary`). Screenshot via MCP menerima base64 (JSON-only), bukan
   multipart; urutan validasi route asli dipertahankan (cek storage → cek state task SEBELUM upload
   → validatePhoto → upload → attach) supaya tidak ada orphan bytes.
6. **Perbaikan bug laten `proxy.ts`**: komentar mengklaim `/api/agent/*` exempt dari cookie-gate
   `DASHBOARD_PASSWORD`, tetapi `PUBLIC_PATHS` tidak memuatnya — begitu env var itu disetel, semua
   call Hermes akan ditolak 401 oleh proxy sebelum sampai ke handler. Sekarang `/api/agent` dan
   `/api/mcp` resmi masuk `PUBLIC_PATHS` (auth tetap dijalankan oleh handler sendiri via bearer key).

## Alternatif yang ditolak

- **Stdio server terpisah** (proses Node lokal yang memanggil REST): cocok untuk konsumen lokal, tapi
  Hermes butuh endpoint remote; menambah artefak deploy kedua tanpa manfaat.
- **MCP akses DB langsung** (import lib + `getDbOrThrow()` tanpa HTTP): menghindari hop jaringan,
  tetapi menduplikasi validasi level-route atau melewatkannya; jalur HTTP tunggal menjaga satu titik
  auth + validasi. Dipilih wrapper REST-equivalent.
- **Streamable HTTP penuh dengan SSE/session**: lebih "lengkap", tapi membuka koneksi streaming
  pertama melalui openship yang perilakunya tak terdokumentasi; stateless JSON memberi jaminan
  request/response biasa.
- **Fitur `experimental.mcpServer` Next.js 16**: dev-only (terpasang di hot-reloader) dengan tools
  debugging internal fixed — tidak dapat dipakai produksi.

## Konsekuensi

- Hermes bisa memakai MCP atau REST secara bergantian; keduanya menulis ke DB yang sama dan menghasilkan
  event `activity_log` yang identik (tidak ada pembeda sumber — dianggap fitur).
- `docs/openapi.json` sengaja TIDAK berubah: spec itu mendokumentasikan REST yang tetap utuh; JSON-RPC
  tidak bisa diekspresikan OpenAPI. Dokumentasi MCP ada di `docs/hermes-agent-brief.md`.
- Kunci auth REST dan MCP masih berupa satu `AGENT_API_KEY` bersama — revocation harus menyentuh dua
  antarmuka sekaligus. Pemisahan key per interface menjadi opsi masa depan bila dibutuhkan.
- Batas praktis body: screenshot base64 dideklarasi ≤~7MB decoded (default `proxyClientMaxBodySize`
  Next 16 = 10MB); screenshot nyata umumnya <500KB.
