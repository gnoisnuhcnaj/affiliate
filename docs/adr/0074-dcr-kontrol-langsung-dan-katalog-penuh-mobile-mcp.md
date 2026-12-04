# DCR, kontrol langsung sesi panjang, dan katalog penuh Mobile MCP

Tanggal: 2026-12-04. Status: dirilis internal v0.1.3 (memperbarui ADR-0073); dokumen keputusan ini sendiri bukan aktivasi produksi/customer tanpa provisioning terpisah (customer multi-company tetap tertutup).

## Konteks

Pada ADR-0073, native Mobile MCP control mewajibkan registrasi client manual, membatasi grant kontrol maksimal 5 menit, memaksa klik persetujuan browser untuk setiap perintah (`/api/agent-mcp/native/operations`), memutus sesi MCP saat access token berotasi, dan menolak seluruh tool katalog di luar operasi perangkat sederhana (termasuk `mobile_list_available_devices`, recording, cloud, dan file workspace). Dalam praktik, MCP client modern (Claude Code, Antigravity, Codex, dan klien `@modelcontextprotocol/sdk`) mengandalkan discovery `/.well-known/*`, RFC 7591 Dynamic Client Registration (DCR), callback loopback `localhost` ber-port dinamis (RFC 8252 §7.3), serta eksekusi langsung dalam satu sesi delegasi yang panjang tanpa gangguan klik per-tap.

## Keputusan

1. **RFC 7591 Dynamic Client Registration & Discovery**:
   - Menambahkan `POST /api/agent-mcp/native/register` (`lib/agent-mcp/native-control-dcr.ts`) dengan gate `withNativeControlRoute`, body JSON terbatas 8 KiB, rate limit `reserveAgentAttempt` (`429` + `Retry-After: 60`), khusus public PKCE client (`token_endpoint_auth_method: 'none'`), serta transaksi restricted role + `set_config('app.workspace_id', ...)` yang hanya memakai `INSERT` column-scoped pada `agent_clients`.
   - Mengiklankan `registration_endpoint` di `/.well-known/oauth-authorization-server/api/agent-mcp/native`.
   - Menambahkan `GET /.well-known/oauth-protected-resource` yang mengembalikan metadata native bila aktif dan `404` JSON (bukan `503`) bila nonaktif agar fallback discovery SDK tidak batal.
   - Mengecualikan `/.well-known/*` dan `/api/agent-mcp/native/register` di `proxy.ts` serta menghapus path mati `/api/mobile-bridge`. Proyeksi grant browser menggunakan `inArray(agentClients.id, grantClientIds)` agar nama client aktif tidak hilang saat client DCR melebihi 100 baris.

2. **Kompatibilitas OAuth & Loopback Parity (RFC 8252 §7.3)**:
   - Menyamakan perlakuan loopback `http://localhost` (dengan atau tanpa port) seperti `127.0.0.1` dan `[::1]`, dengan pencocokan port-agnostik namun host/path/query tetap eksak.
   - Mendukung default `scope` tunggal dan `resource` kanonis saat dihilangkan, normalisasi `offline_access`, mengabaikan parameter standar non-sensitif (`prompt`, `login_hint`, `max_age`), mengizinkan `client_secret=''` kosong dan validasi `scope` opsional pada `/token`, serta melewati `/login` bagi browser yang sudah terautentikasi (`agentLoginPath` langsung ke `/agent-access/native` dan `app/login/page.tsx` redirect bila sesi aktif).
   - Menambahkan alias `workspaceId === 'current'` dan field `mcpUrl` pada GET `/api/agent-mcp/native/auth/[workspaceId]`.

3. **Grant Kontrol 12j/24j & Kontinuitas Rotasi Token**:
   - Menaikkan `AGENT_CONTROL_TTL_MS` menjadi 24 jam dengan default 12 jam (`AGENT_CONTROL_DEFAULT_TTL_MS`), mendukung `expiresAt` opsional saat consent (dibatasi `<= 24 jam`), serta menaikkan TTL sesi katalog connector (`registerCatalog`) menjadi 24 jam.
   - Membatasi TTL `native_mcp_client_sessions` oleh `min(24h, grant.expiresAt, connectorSession.expiresAt)` (bukan TTL access token 15 menit), dan tidak mengunci `resolve`/`revoke`/`nativeGrantAuthorizer`/`listTools` ke `accessTokenHash` awal agar rotasi `refresh_token` menjaga `mcp-session-id` tetap hidup.
   - Mengoptimalkan `loadSession` agar memverifikasi `catalogDigest` tanpa dekripsi AES-GCM berulang pada setiap poll/checkpoint/complete (dekripsi penuh tetap dilakukan di `readCatalog` dan `enqueue`), serta memverifikasi `complete` via claim proof + status `dispatch_authorized` tanpa memanggil ulang cek expiry access token sehingga aksi HP yang sudah berjalan tidak macet menjadi `unknown`.

4. **Eksekusi Langsung & Pemisahan Status HTTP**:
   - Menghapus jalur antrean persetujuan per-perintah (`/api/agent-mcp/native/operations`, `native-control-operator-http.ts`, `native-operation-requests.ts`, `native-operation-consent.ts`) dan `requestApproval`; perintah dieksekusi langsung di bawah delegasi kontrol aktif dengan satu kali prefetch `listTools()` per request HTTP.
   - Memisahkan `NativeAuthError` (`401` + `WWW-Authenticate: Bearer resource_metadata="...", scope="devices:control"`) dari `NativeConnectorUnavailableError` / connector atau HP offline (`503` JSON-RPC tanpa `WWW-Authenticate`), mengembalikan `405` untuk `GET` sebelum pemeriksaan session handle, dan men-default header `mcp-protocol-version` yang hilang ke `2025-03-26`.

5. **Katalog Penuh Mobile MCP**:
   - `nativeControlCapabilities(binding)` membangun kepemilikan sesi delegasi langsung dari perangkat grant (`hostInventory: true`, `recordingDevices: serials`, `cloudAccount: true`, `cloudAllocation: true`, `allowWorkspaceFiles: true`) tanpa baris consent per-tap. Di sisi connector, `mobile_list_available_devices` difilter hanya ke serial perangkat delegasi dan path file relatif disandbox ke direktori workspace connector.

## Konsekuensi & Batas Verifikasi

- Klien MCP standar dapat terhubung lewat satu URL (`/api/agent-mcp/native`) melalui discovery + DCR + consent sekali per sesi 12–24 jam tanpa klik berulang per perintah.
- Revokasi grant, kehilangan izin IAM/Accounts Manage, atau disconnect sesi tetap segera memblokir panggilan baru; efek aksi HP yang sudah selesai tidak dapat dibatalkan retroaktif.
- Perubahan ini adalah implementasi source lokal dan **bukan** klaim aktivasi produksi, provisioning SQL produksi, atau hardware/client acceptance produksi (tetap mengikuti `docs/research/remote-mobile-mcp-acceptance.md`).
- Verifikasi live single-workspace pada perangkat fisik tanggal `2026-12-04` (v0.1.3, Antigravity native MCP client ke Samsung Galaxy S22 `SM-S901E`, serta batasan sekuensial host lock dan sisa tool yang tetap **not tested**) dicatat di `docs/research/remote-mobile-mcp-acceptance.md`.
