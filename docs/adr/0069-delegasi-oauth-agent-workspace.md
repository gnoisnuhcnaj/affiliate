# Delegasi OAuth agent per workspace

Tanggal: 2026-11-17
Status: diterima untuk M1 internal; public/customer activation tertutup

## Context

Mobile MCP single-owner pilot berhasil membuka TikTok melalui website. Ini bukan bukti bahwa global AGENT_API_KEY atau pilot JSON dapat dipakai semua pelanggan. User menyetujui agent harness → MCP website → connector authorized → Mobile MCP, dengan autentikasi user dan pemisahan perusahaan.

## Keputusan

- `/api/agent-mcp` terpisah dari legacy `/api/mcp`; jangan forward credentials atau expose global tools. M1 hanya `devices:read`/`list_devices`. Tidak ada tool kontrol/screenshot dalam grant awal.
- Authorization Code + PKCE S256, exact registered callback (numeric loopback port exception), exact canonical resource, explicit authenticated user consent, scoped device grant, hashed one-use code/access/refresh records.
- Fresh IAM/workspace/page/client/grant checks berlaku setiap read/exchange. Role tidak disimpan dalam token. Refresh rotation atomik; replay revoke family harus commit, bukan rollback saat error dikembalikan.
- Token bootstrap menggunakan narrow SECURITY DEFINER fixed-searchpath function hanya untuk context lookup; PUBLIC EXECUTE revoked. Restricted runtime role tetap melakukan scoped transaction+RLS+fresh authorization. Tidak menyediakan owner/migration pool kepada public OAuth runtime.
- Public route/metadata tetap503 sebelum DB sesuai customer guard ADR0067, tanpa env bypass. Handler internal diuji dengan SDKclient dan disposable PostgreSQL nonowner/nonBYPASSRLS. Tidak menganggap internal tests sebagai customer activation.
- Consent UI/HTTP dan grant revoke memakai opaque staff session; Creator/dev/global API key bukan delegasi customer. Existing session masih deployment-scoped; multi-company onboarding/activation memerlukan milestone terpisah.

## Batas

Migrations0077–0082 additive kosong, tanpa data adoption/backfill. Production role provision, migration backup/review, rate/cleanup operations, actual Codex/ClaudeCode interoperability dan scoped mutative connector protocol belum otomatis diotorisasi. UI/HTTP readiness dan hasil tes rinci di `docs/research/scoped-agent-mcp.md`.
