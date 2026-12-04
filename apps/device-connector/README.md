# Affiliate Phone Connector — Windows x64

Unified Windows tray connector for pairing a single physical Android device with Affiliate LivouGroup and optionally running full `@mobilenext/mobile-mcp` native agent control. Local UI is a system tray menu and native pairing/consent dialogs only (no renderer window, auto-updater, or public ADB listener).

## Build Profiles & Safety Boundaries

- **Customer / Status-only (`pnpm bundle:customer` → `dist-customer/main.cjs`, `customer-builder.json`)**:
  - Compiles `CUSTOMER_STATUS_BUILD=true`, completely stripping native control out of the bundle.
  - Restricted strictly to `https://affiliate.livougroup.com` status reporting.
- **Unified Internal / Native Control (`pnpm bundle` → `dist/main.cjs`, `pnpm bundle:native-control` → `dist-native-control/main.cjs`)**:
  - Packaged by `internal-test-builder.json` (`release-internal-test`) and `internal-native-control-builder.json` (`release-internal-native-control`) under the shared internal identity (`com.livougroup.affiliate.device-status-internal-test`) so the encrypted DPAPI pairing in `private-internal-inventory` is reused with zero re-pairing.
  - `--customer` and `--native-control` are mutually exclusive in `build.mjs`.
  - Startup and Windows login auto-resume (`--internal-inventory --resume-status`) remain status-only; agent control is never auto-started and always requires clicking **Aktifkan Kontrol Agent** plus explicit confirmation.

## System Tray Flow

1. **Hubungkan Perangkat (Pairing)...** — Automatically checks cached/local Google Platform-Tools or downloads official verified `adb.exe` via `managed-adb.mjs` (with manual `adb.exe` fallback if offline), then pairs a single authorized physical Android via downloaded one-time pairing JSON and stores the machine token with Windows DPAPI.
2. **Aktifkan Kontrol Agent / Matikan Kontrol Agent** (internal unified builds only) — Shows a concise confirmation dialog, starts full native `@mobilenext/mobile-mcp` control alongside a parallel read-only status heartbeat, and stops cleanly on toggle.
3. **Diagnosis USB** — Runs `adb devices -l` safely (`shell: false`, bounded output) and reports device counts only (no serials or raw output).
4. **Keluar** — Gracefully aborts in-flight requests and closes MCP transports while preserving durable receipts and uncertain locks.

## Full 34-Tool Host Safety & `agent-workspace`

- Before spawning `NativeMobileMcp`, the connector creates a dedicated private workspace folder at `<stateDirectory>/agent-workspace` (mode `0700`, inheriting strict per-user Windows ACLs) and passes it as `cwd` to both `NativeMobileMcp` and `createNativeControlAuthorizer`.
- All 34 pinned `@mobilenext/mobile-mcp@1.0.17` tools are authorized for the paired device (`devices: [selectedSerial]`, `recordingDevices: [selectedSerial]`, `hostInventory: true`, `cloudAccount: true`, `cloudAllocation: true`, `allowWorkspaceFiles: true`):
  - Local file operations (`mobile_install_app`, `mobile_save_screenshot`, `mobile_get_device_logs`, `mobile_start_screen_recording`) are confined strictly inside `agent-workspace` and verified against symlinks/reparse points via `createNativeFileVerifier`.
  - `mobile_list_available_devices` results are filtered inside `createNativeControlRunner` to expose only `selectedSerial`; all other tool results pass through unchanged.
  - Unreviewed/unknown extension tools remain explicitly denied.
  - Polling runs every 1s by default and seamlessly renews the catalog session `< 60s` before expiry (failing closed if the catalog digest changes).
  - Durable command receipts (`FileCommandStore`) and `native-host.lock` prevent replay of uncertain executions.

## Commands

```sh
corepack pnpm --dir apps/device-connector run bundle
corepack pnpm --dir apps/device-connector run bundle:customer
corepack pnpm --dir apps/device-connector run bundle:native-control
```
