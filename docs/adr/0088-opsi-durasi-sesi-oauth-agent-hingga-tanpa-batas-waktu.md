# ADR-0088: Opsi durasi sesi OAuth agent hingga tanpa batas waktu

- **Status:** Diterima
- **Tanggal:** 2026-12-06
- **Memperbarui:** ADR-0074 (masa berlaku delegasi & sesi klien OAuth)

## Konteks

Pada ADR-0074, persetujuan OAuth kontrol HP (`devices:control`) dibatasi maksimal 24 jam (default 12 jam) dan refresh token family dibatasi 30 hari, sementara `native_mcp_client_sessions.expires_at` ikut terpotong oleh TTL 24 jam katalog connector. Untuk operasional internal kantor yang memakai perangkat terpercaya (misalnya laptop owner/admin), login ulang setiap 12–24 jam menghambat alur kerja harian.

## Keputusan

1. **Enam opsi durasi sesi OAuth (`lib/agent-auth/durations.ts`):**
   - `24 jam`, `1 minggu`, `2 minggu`, `30 hari` (default), `90 hari`, dan `Tidak kedaluwarsa (sampai dicabut)`.
   - Berlaku seragam untuk persetujuan OAuth `devices:control` maupun `devices:read` melalui komponen `Select` pada `components/agent-consent-panel.tsx`.
2. **Representasi `Tidak kedaluwarsa` tanpa migrasi DDL:**
   - Menggunakan sentinel ISO-8601 kanonik `AGENT_NEVER_EXPIRES_AT = '9999-12-31T23:59:59.000Z'` pada kolom `expires_at` (`text NOT NULL`) yang sudah ada di `agent_delegations`, `agent_token_families`, dan `native_mcp_client_sessions`.
   - `isValidAgentDelegationExpiry()` menerima tepat `AGENT_NEVER_EXPIRES_AT` atau timestamp masa depan dalam batas `(now, now + 90 hari]`, dan tetap menolak timestamp arbitrer di luar batas.
3. **Pengaman keamanan tetap aktif:**
   - Access token tetap berumur pendek (`AGENT_ACCESS_TTL_MS = 15 menit`) dan berputar otomatis di belakang layar melalui `rotateAgentRefreshToken` dengan deteksi reuse pada token family.
   - `agent_token_families.expires_at` dan `native_mcp_client_sessions.expires_at` mengikuti `grant.expiresAt`; `resolveLiveConnectorSession` tetap memvalidasi sesi katalog Windows connector yang aktif, generation bridge, dan status online perangkat.
   - Tombol **Cabut** di `AgentGrantList` (yang kini menampilkan `Tanpa batas waktu (sampai dicabut)` untuk sentinel) maupun pencabutan izin IAM/Team langsung memutus access token, refresh token, dan sesi MCP secara seketika.

## Konsekuensi

- Tidak memerlukan perubahan schema PostgreSQL atau `GRANT` role terbatas baru.
- Sesi `Tidak kedaluwarsa` maupun `30 hari`/`90 hari` bertahan melampaui siklus 24 jam tanpa login ulang, sementara pencabutan manual tetap instan.
