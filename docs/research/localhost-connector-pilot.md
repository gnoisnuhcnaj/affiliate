# Localhost connector pilot via Tailscale

Date: 2026-11-14. Source-only preparation while office Windows is offline. No Serve, server, remote install, public tunnel, production operation, or phone screen read was performed in this slice.

## Prepared

- `scripts/device-connector-pilot.mjs`: foreground user-host Next dev process on loopback4390; fresh `.scratch/connector-local-*` PGlite directory; generated session/encryption/bootstrap secrets; synthetic legacy admin and Mobile MCP connection via existing HTTP services. Private operator file mode0600, credentials never printed. Explicitly empty inherited/dotenv configuration prevents normal local production/cloud settings loading into the child. Parent env and existing dotenv files unchanged. This launcher has syntax/config tests but has NOT yet been run end-to-end.
- `scripts/device-connector-pilot-proxy.mjs`: loopback4392; exact POST `/api/mobile-bridge/{selectedId}` and configured Host only. Does not expose localhost dashboard, auth/setup, media, legacy agent or `/api/mcp`. Stream body2.8MB, bounded response and request deadline. No credential logs.
- `PGLITE_DATA_DIR` via `lib/pglite-directory.ts`: preserves default data/pg without opt-in, absolute non-root override; production still requires DATABASE_URL. Locks retained. Launcher uses fresh directory, never existing user DB.
- Pairing API returns configured `.ts.net` HTTPS origin only in explicitly enabled development pilot. Download uses that origin, while normal pairing retains browser origin. No global Origin/authorization relaxation. Payload substitution tested in helper; real browser download QC pending.
- `scripts/device-connector-transfer.mjs`: no-overwrite chunks16MiB with sizes+SHA256. Actual package prepared as11parts under ignored `apps/device-connector/release/transfer-parts-20261114`. Source174102965bytes, SHA256 `5e1e3ea2659e183055f875f081fd0e3e23d66a563dc748286d33fab8360b5cac`.
- `scripts/device-connector-transfer-restore.ps1`: checks part names/types/duplicates/sizes/hashes, reconstructs into new directory with CreateNew and whole SHA check. Does NOT extract or run code. Windows execution/PowerShell syntax verification is pending; never relax execution policy to run it. Manifest is integrity bookkeeping, not publisher authentication; compare its whole hash against independently recorded source hash.

## When Windows is available

1. User completes official Tailscale installation/license/UAC/login into approved tailnet. Mac installation is already Running; Windows was not a listed peer at preflight. Never use public Funnel or expose ADB.
2. Obtain Mac HTTPS `.ts.net` name without printing identities unnecessarily. Before first certificate issuance, explain certificate-transparency hostname disclosure and handle required human consent. No Serve modification yet.
3. User runs in foreground (replace host with actual approved name):
   `! node scripts/device-connector-pilot.mjs https://MAC.TAILNET.ts.net`
   Keep terminal open; Ctrl+C gracefully stops it. Do not start another dev server concurrently; existing Next dev lock may refuse. No production build/start with PGlite.
4. Verify fresh pilot DB, login, credentials absent from logs, no external provider calls; operator opens loopback URL and reads private operator details manually. Do not paste secret file into agent/chat. Launcher must pass actual initialization before proceeding; do not call it validated from config tests alone.
5. Configure only owned Tailscale Serve reverse proxy to127.0.0.1:4392 (preserving Host), record exact config. Test permitted machine path and wrong path/token refusal. Normal operator UI stays on Mac localhost; certificate/Funnel/policy prompts require human action. No public or full-app proxy fallback.
6. Transfer parts privately; verify on Windows in fresh non-OneDrive directory. Preserve prior `.zip.part`; no silent overwrite/delete. Independently compare full SHA before safe path-checked extraction or app launch. Stop SmartScreen/UAC and hand back to user.
7. Actual native tray/ACL/DPAPI/adb picker checks, pairing and inventory are still required. No screenshot until explicit user screen-content consent. No mutating phone tools exist in current adapter.
8. Revoke test bridge, stop connector and server, remove only owned Serve rule. Preserve unknown jobs/locks and test data; deletion needs confirmation.

## Verification and remaining work

32 tests /12files PASS including config masking, directory default/override, proxy wronghost/path/method/oversize refusal, transfer roundtrip/hash/nooverwrite and existing bridge/runner synthetic regression. TypeScript/syntax/lint/diff checks run separately. No full-suite/Next build or live launcher/browser/nativeWindows QC implied. Test environment masking is config-tested; actual Next dotenv inheritance/startup and synthetic admin lifecycle require runtime acceptance. No MCP agent device tools added: Codex/Claude Code integration is a later scoped website-tool milestone, not direct remote desktop access.
