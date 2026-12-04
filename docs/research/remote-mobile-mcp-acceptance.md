# Remote Mobile MCP acceptance

Tanggal: 2026-12-03. Target dan boundary: ADR-0072. Ini checklist source/release, bukan bukti seluruh fitur sudah live.

## Dua lifecycle

- Pairing bridge mengikat Windows/HP ke website. Pairing lama dan receipt tidak dihapus saat agent disconnect.
- Delegasi agent mengikat user/client/scope/perangkat. Login browser + PKCE memberi izin; MCP bukan credential global AGENT_API_KEY.
- Disconnect transport tidak sama dengan revoke delegasi. DELETE sesi MCP menutup sesi tersebut; revoke delegasi menghentikan penggunaan credential terkait. Perintah yang sudah berefek di HP tidak dapat di-undo dengan revoke.
- Status-only auto-resume setelah Windows login tidak memberi izin native control. Kontrol perlu consent lokal tersendiri; berhenti/logout/keluar harus menghentikan runner dan child transport.

## Acceptance per jalur

| Bukti | Status awal sesi | Syarat selesai |
|---|---|---|
| Inventory Windows–website, reboot, USB replug | Sudah lulus pada connector 0.1.2 | Reuse bukti; regression tests tidak menghapus pairing |
| Native transport/schema/results | Synthetic tests tersedia | Upstream schema/arguments/result tidak dibungkus ulang atau dipersempit permanen |
| Gateway HTTP + database | Native routes/composition ditambahkan, focused tests + disposable PostgreSQL lulus | Missing config fail-closed; real hosted route/client acceptance tetap belum diuji |
| Native Windows host loop | Source mode `--native-control` ditambahkan; installer status 0.1.2 tidak berubah | Fresh local control consent, verified runtime, durable receipt, host lock, bounded outbound transport; exact Windows candidate belum diuji |
| Agent client interoperability | Produksi belum diverifikasi | Client nyata login/consent/initialize/tools/list/call/revoke dengan registered callback |
| Per-user isolation | Scoped foundations tersedia | Wrong user/token/client/workspace/bridge/session/generation ditolak, termasuk setelah demotion/revoke |
| Hardware control | Belum diuji dalam sesi ini | Satu aksi aman yang diotorisasi, observed readback, revoke sebelum dispatch menolak |
| Customer multi-company | Sengaja tertutup | Milestone isolasi/onboarding/release terpisah; tidak dibuka lewat flag inventory |

## Deadline dan interoperabilitas

Foundation existing menggunakan control grant maksimal lima menit, sesi MCP client maksimal lima menit (juga dibatasi expiry access token/connector), connector catalog session tiga puluh menit dan default wait per native tool dua menit. Ini bukan login kontrol permanen. Jangan memperpanjang grant tanpa keputusan tersendiri; re-consent/reinitialize dan perilaku refresh/expiry perlu diuji pada client nyata. Reverse proxy harus mendukung request sesuai budget yang direview, tanpa menganggap koneksi HTTP panjang sebagai bukti command selesai.

Compatible MCP client harus mendukung transport dan autentikasi yang disediakan, serta callback yang terdaftar. Memakai standar MCP/OAuth tidak berarti seluruh client otomatis mendukung onboarding identik. Jangan mengiklankan unrestricted dynamic registration jika endpoint belum tersedia.

## Katalog bukan jaminan eksekusi

Seluruh tool upstream boleh tetap ditemukan dengan native schema. Resource policy dan consent menentukan apakah suatu invocation boleh dieksekusi. Status acceptance tiap tool harus salah satu: **passed**, **not tested**, **provider unavailable**, **platform unsupported**, atau **integration gap**. Jangan memakai status discoverable sebagai passed.

- Device-only tools: membutuhkan serial tepat yang didelegasikan, perangkat fresh, local consent dan operation consent. Operasi berkonsekuensi tetap perlu persetujuan; label readOnly upstream bukan otoritas.
- Native batch: tidak dipecah menjadi retryable steps; inspect seluruh nested target/resource dan pertahankan receipt satu invocation.
- Files/install/saveTo: membutuhkan ownership read/write dan pengamatan filesystem host nyata; server tidak boleh mengarang bukti Windows. UNC/ADS/reparse/out-of-root ditolak.
- Cloud allocation/release/login: membutuhkan account/reservation/provider provenance; izin device bukan izin billing/cloud.
- Recording: membutuhkan lifecycle/resource/output/cleanup yang diotorisasi, bukan sekadar device grant.
- Unknown future tools: tetap fail-closed sampai interpreter resource direview.

## Bukti lokal sebelum perubahan

- 26 tests/5 files native transport/lifecycle/user/machine/queue: PASS.
- 57 tests/10 files native resources/consent/executor + inventory credential/startup regression: PASS.
- 17 PostgreSQL integration tests: PASS dalam cluster disposable PG17 Unix-socket-only; bukan database aplikasi lokal/produksi.
- 8 tests/5 files OAuth authorize/browser/rate/native-read + domain docs: PASS.
- 19 tests/3 files native DB/operation consent/operator HTTP: PASS (overlaps consent coverage above; do not sum as unique tests).
- 39 tests/7 files consent callback/flow/grant, inventory client/reporter, pinned upstream catalog/adapter: PASS.
- TypeScript baseline: PASS.

Hasil di atas baseline sebelum wiring baru, bukan hasil final perubahan.

## Implemented source dan gap end-user

Initialize native mengirim standard MCP `instructions` berisi identifier satu HP yang benar-benar didelegasikan setelah fresh access/grant check, bukan inventory seluruh host. Ini membantu client mengisi native `device` tanpa membuka tool host inventory; schema tools tetap upstream. SDK `getInstructions()` diuji tidak mengandung serial perangkat lain.

Native transport `/api/agent-mcp/native` kini mounted di balik explicit native gate; machine route `/api/internal-native` memakai machine/authority pool terpisah. Authorize/token/control browser decision dan operation review JSON endpoints tersedia. Katalog dipilih server dari satu bridge yang didelegasikan, bukan session ID pilihan agent. Approval human menyimpan resource device-only dan exact consent dalam satu transaksi.

Update 2026-12-04: UI `/agent-access/native` kini memakai consent/grant/review existing, manual client registration dan validasi field; halaman memerlukan fresh session + Manage Accounts pada workspace server-bound. Native memakai audience endpoint-specific, path-scoped issuer/discovery dan pending cookie/login return terpisah (ADR-0073). Inventory UI/metadata tetap read-only. Browser QC fixture memverifikasi field kosong, registrasi, approval/revoke operasi, revoke grant dan container390px tanpa overflow; screenshot diperiksa, semua tab Affiliate-QC ditutup dan fixture tanpa database dihentikan graceful. Ini bukan real Supabase login/callback/client/HP acceptance.

**Belum selesai sebagai release end-user:** actual MCP client interoperability, installer Windows native yang dipasang dan hardware acceptance belum diverifikasi. Registrasi client manual masih diperlukan; DCR tidak diiklankan. Customer multi-company dan file/cloud/recording tetap gate terpisah. Production provisioning/deploy/distribusi bukan bagian implementasi lokal.

## Verifikasi onboarding 2026-12-04

- Main final combined targeted onboarding/discovery/gateway/UI/build-profile regression: **69 tests/16 files PASS**; additional authorized-device initialization seam **10 tests/2 files PASS** (overlap, do not sum).
- Main independently reran disposable PostgreSQL: **18/18 PASS**, including native audience/token/login-return, restricted client-registration INSERT and denied UPDATE/DELETE, device-only ownership and separate machine/authority round-trip. Cluster stopped/removed by launcher.
- TypeScript PASS. Targeted UI/gateway ESLint clean after deferring initial consent load through a cancellable zero-delay timer (same pattern as review); consent/UI16tests3filesPASS afterward. No blanket repository lint-clean claim.
- Browser QC synthetic fixture: native consent copy, empty form validation, explicit client registration, operation approval/revoke, grant revoke and390px container no overflow. Screenshot inspected; Affiliate-QC closed; DB-free Vite fixture stopped SIGINT130 intentionally.
- Full `corepack pnpm test` is **not green**: 21 failed/323 passed files; 38 failed/2026 passed tests (2064 total), 1 unhandled error. Retained output identifies `tests/media-audit-route.test.ts:43` invoking an unmocked `requirePagePermission` in the storage audit route; the other failure details were truncated. No pre-change comparison was run, so these are not asserted to be pre-existing. No unrelated fixes applied.
- Full repository lint is not clean (unregistered react-hooks rule under scratch; untouched kanban explicit-any reported). Targeted source lint status above is separate.
- Native internal bundle built locally successfully; compile-time native=true/customer=false and runtime manifest verified. Resolved builder identity matches status package; no version bump. Main host/build regression **51 tests/5 files PASS**. No NSIS installer built or installed; both internal candidates share executable/app identity and must not be installed side by side.
- No real model provider/client authentication, phone, production or installer installation exercised.

## Verifikasi wiring 2026-12-03

- Final targeted regression: **128 tests/23 files PASS**, termasuk gateway initialize/catalog/queued call/approval/DELETE, policy/config/route gates, native transport/receipts, OAuth scope dan inventory startup.
- **18 PostgreSQL integration tests PASS**, termasuk tiga dedicated restricted logins, device-only ownership, machine claim/checkpoint/complete dan intact native result; authority dapat scoped read tetapi tidak dapat menulis registry/consent. Fixture memakai bridge tersendiri agar tidak menghapus unknown jobs yang sengaja ditinggalkan test sebelumnya.
- TypeScript `tsc --noEmit --incremental false`: PASS.
- Review startup memperbaiki fingerprint ADB tersimpan sebelum eksekusi dan menunggu heartbeat pertama sebelum runner dinyatakan siap; regression tests PASS.
- Satu run PostgreSQL awal gagal karena assertion keliru melarang scoped READ pada authority; diperbaiki menjadi read-allowed/write-denied. Run berikutnya menemukan fixture berbagi bridge dengan unknown jobs; fixture diisolasi, guard unknown tidak dilonggarkan. Tidak ada reset database aplikasi.
- Internal source mode memakai pairing dan direktori `private-internal-inventory` existing, native receipt/host lock terpisah, outbound `/api/internal-native`. Build customer/status existing tetap menonaktifkan native control. Profile internal native `internal-native-control-builder.json` dan script `bundle:native-control` kini tersedia secara eksplisit, mempertahankan identitas aplikasi internal; ini bukan installer yang telah dipasang/ditandatangani/diuji Windows.

 Acceptance hardware/installer tidak dilakukan melalui unit test. Production grants, deploy dan distribusi installer harus direview terpisah; jangan menjalankan ulang provisioning inventory sebagai cara membuka native control.

## Verifikasi live produksi single-workspace (v0.1.3 — 2026-12-04)

- **Provisioning & rollout:** tiga role capability + SCRAM login terpisah (`affiliate_native_{user,machine,authority}_runtime`) telah diprovision di `openship-supabase-db`, image `ghcr.io/gnoisnuhcnaj/affiliate:v0.1.3` di-deploy (`dep_8tNkH9nZmSYNLB2J`), Windows Connector terpadu `0.1.2` ditingkatkan (`--native-control`, mempertahankan pairing inventory DPAPI existing), dan persetujuan lokal `Aktifkan Kontrol Agent` diaktifkan pada host Windows.
- **Live-verified** (**passed**): pengujian end-to-end dari klien MCP native Antigravity (`livou-mobile` → `https://affiliate.livougroup.com/api/agent-mcp/native`) ke perangkat fisik Samsung Galaxy S22 (`SM-S901E`, Android 16, `RRCT602T43R`) memverifikasi OAuth 2.1 + PKCE + RFC 7591 DCR (`POST /api/agent-mcp/native/register`), consent 1-klik pada `/agent-access/native`, discovery katalog 34 tool, rotasi `refresh_token` pada `mcp-session-id` yang sama, serta eksekusi tool langsung: `mobile_list_available_devices`, `mobile_get_foreground_app`, `mobile_list_apps`, `mobile_launch_app` (`com.ss.android.ugc.trill`), `mobile_press_button`, `mobile_swipe_on_screen`, `mobile_list_elements_on_screen`, dan `mobile_take_screenshot`.
- **Batasan operasional yang diamati:** panggilan paralel yang tumpang tindih menabrak host lock perangkat tunggal di Windows dan mengembalikan `503 Service Unavailable`; klien wajib memanggil tool secara sekuensial satu per satu (atau menggabungkan urutan deterministik lewat `mobile_batch_commands`).
- **Batas verifikasi jujur:** sisa tool dalam katalog 34 tool yang belum dijalankan pada perangkat fisik (misalnya `mobile_install_app`, `mobile_uninstall_app`, `mobile_start_screen_recording`, `mobile_stop_screen_recording`, dan tool alokasi cloud provider) tetap berstatus **not tested**, dan customer multi-company tetap tertutup.

## Verifikasi suite & lint penuh (2026-12-05)

- Pada branch `main` (setelah perbaikan guard & mock test `60b029b`, rilis `v0.1.4`, dan pembersihan konfigurasi ESLint), seluruh pemeriksaan repo lulus: `corepack pnpm test` terisolasi **309/309 file (1.986/1.986 test) PASS**, `corepack pnpm test:workspace:postgres` **17/17 PASS**, `corepack pnpm typecheck` **PASS**, dan `corepack pnpm lint` **0 error** (exit `0`).
- Status lulus unit/integrasi/lint di atas tidak mengubah klasifikasi tool perangkat fisik yang masih **not tested** pada seksi verifikasi live sebelumnya.
