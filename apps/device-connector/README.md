# Affiliate Phone Connector — Windows x64

Unified Windows tray connector for pairing a single physical Android device with Affiliate LivouGroup and optionally running full `@mobilenext/mobile-mcp` native agent control. Local UI is a system tray menu and native pairing/consent dialogs only (no renderer window, auto-updater, or public ADB listener).

## Build Profiles & Safety Boundaries

- **Customer installer (`pnpm pack:customer`, `customer-builder.json`)** ships the complete app from `dist-native-control` and must be signed (ADR-0100). `CONNECTOR_ORIGIN` sets the website it belongs to at bundle time.
- **Status-only bundle (`pnpm bundle:customer` → `dist-customer/main.cjs`)**, no longer shipped to customers:
  - Compiles `CUSTOMER_STATUS_BUILD=true`, completely stripping native control out of the bundle.
  - Restricted strictly to `https://affiliate.livougroup.com` status reporting.
- **Unified Internal / Native Control (`pnpm bundle` → `dist/main.cjs`, `pnpm bundle:native-control` → `dist-native-control/main.cjs`)**:
  - Packaged by `internal-test-builder.json` (`release-internal-test`) and `internal-native-control-builder.json` (`release-internal-native-control`) under the shared internal identity (`com.livougroup.affiliate.device-status-internal-test`) so the encrypted DPAPI pairing in `private-internal-inventory` is reused with zero re-pairing.
  - `--customer` and `--native-control` are mutually exclusive in `build.mjs`.
  - **Zero-Click Plug-and-Play (ADR-0084):** On startup and Windows login (`--internal-inventory --resume-status`), internal builds automatically arm the background USB watcher (`schedulePlugAndPlayWatch`), verify the saved ADB binary SHA-256, wait while `native-host.lock` still guards a command that may be running (ADR-0103), and as soon as the paired phone is plugged in via USB, automatically start status heartbeat + remote `livou-mobile` Kontrol Agent + scheduled Multi-HP Auto Upload simultaneously over one shared FIFO-serialized `NativeMobileMcp` transport (`createSharedNativeMcp`) with zero modal popups.

## System Tray Flow

0. **Hubungkan ke website** (first start, ADR-0100) — Opens `/connect-pc` in the browser with a connection ID and the hash of a one-use code, shows the matching six digits, waits for approval, prepares Platform-Tools without questions, and starts watching USB. While no phone is usable it still reports the PC and any phone waiting for permission.
1. **Bantuan → Pakai berkas pairing...** (older path) — Automatically checks cached/local Google Platform-Tools or downloads official verified `adb.exe` via `managed-adb.mjs` (with manual `adb.exe` fallback if offline), pairs an authorized physical Android via downloaded one-time pairing JSON (supporting multiple plugged-in phones without unplugging cables), stores the machine token with Windows DPAPI, and on internal builds automatically transitions into Plug-and-Play Kontrol Agent + Auto Upload.
2. **Lanjutkan / Jeda** — Unified manual pause/resume override for the co-hosted Kontrol Agent + Multi-HP Auto Upload session. Clicking **Jeda** pauses plug-and-play auto-reconnect until resumed; clicking **Lanjutkan** resumes immediately without popups.
3. **Bantuan → Periksa sambungan USB** — Runs `adb devices -l` safely (`shell: false`, bounded output) and reports device counts only (no serials or raw output).
4. **Keluar** — Gracefully aborts in-flight requests and closes MCP transports while preserving durable receipts and uncertain locks.

## Full 34-Tool Host Safety & `agent-workspace`

- Before spawning `NativeMobileMcp`, the connector creates a dedicated private workspace folder at `<stateDirectory>/agent-workspace` (mode `0700`, inheriting strict per-user Windows ACLs) and passes it as `cwd` to both `NativeMobileMcp` and `createNativeControlAuthorizer`.
- All 34 pinned `@mobilenext/mobile-mcp@1.0.17` tools are authorized for the paired device (`devices: [selectedSerial]`, `recordingDevices: [selectedSerial]`, `hostInventory: true`, `cloudAccount: true`, `cloudAllocation: true`, `allowWorkspaceFiles: true`):
  - Local file operations (`mobile_install_app`, `mobile_save_screenshot`, `mobile_get_device_logs`, `mobile_start_screen_recording`) are confined strictly inside `agent-workspace` and verified against symlinks/reparse points via `createNativeFileVerifier`.
  - `mobile_list_available_devices` results are filtered inside `createNativeControlRunner` to expose only `selectedSerial`; all other tool results pass through unchanged.
  - Unreviewed/unknown extension tools remain explicitly denied.
  - Polling runs every 1s by default and seamlessly renews the catalog session `< 60s` before expiry (failing closed if the catalog digest changes).
  - Durable command receipts (`FileCommandStore`) and `native-host.lock` prevent replay of uncertain executions. A lock left by a crash is removed by the app itself 150 seconds later, when its command must have ended (ADR-0103); never delete it by hand.

## Commands

```sh
corepack pnpm --dir apps/device-connector run bundle
corepack pnpm --dir apps/device-connector run bundle:customer
corepack pnpm --dir apps/device-connector run bundle:native-control
```
