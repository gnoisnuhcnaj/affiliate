---
name: mobile-operations
description: Standard operating procedure for controlling office Android phones through the livou-mobile MCP server (`livou-mobile_livou-mobile`). Use whenever operating a physical Android device for TikTok, Shopee, or affiliate phone workflows — including checking device status, inspecting UI with `mobile_list_elements_on_screen`, scrolling feeds, reading captions or product commissions, taking targeted screenshots, and enforcing sequential execution and human confirmation gates.
---

# Mobile Operations SOP (`livou-mobile` MCP)

Practical playbook for operating physical office Android phones connected via Affiliate LivouGroup's native Mobile MCP gateway (`livou-mobile_livou-mobile`).

---

## 1. Connection & Pre-Flight

- **MCP server:** `livou-mobile_livou-mobile` (backed by `https://affiliate.livougroup.com/api/agent-mcp/native`, OAuth 2.1 + PKCE + DCR).
- **Inspect schemas first:** Before calling any tool for the first time in a session, read its schema file at `<appDataDir>/mcp/livou-mobile_livou-mobile/<tool>.json` so argument names and types are exact.
- **Step 1 — Discover online device:** Call `mobile_list_available_devices` (no args).
  - Verify `status: "online"`.
  - Capture the delegated `id` (ADB serial, e.g. `RRCT602T43R`) and logical `screenSize` (e.g. `1080x2340`). Pass `device: "<id>"` to all subsequent device tools.
- **Step 2 — Check current state:** Call `mobile_get_foreground_app({ device })` so you know which package/activity is currently open before navigating or sending `BACK`.
- **Troubleshooting:**
  - **`503 Service Unavailable` or device `offline`:** Confirm the Windows host is running `Affiliate Phone Connector` with **`Aktifkan Kontrol Agent`** enabled, USB debugging is connected, and the phone screen is unlocked. Also check whether you accidentally sent overlapping tool calls (see Section 2).
  - **`401 Unauthorized` or expired/revoked grant:** Stop retrying and surface the plugin authorization link `[Livou Mobile Control](customization://livou-mobile)` so the user can re-authenticate and approve a fresh control session on `/agent-access/native`.

---

## 2. Strict Sequential Tool Rule (Critical)

> **NEVER invoke two `livou-mobile_livou-mobile` tools in parallel in the same turn.**

The Windows connector enforces a **single-device host lock** around the active phone transport. Concurrent or overlapping calls immediately fail with `503 Service Unavailable` and leave state ambiguous.

- Execute **strictly 1 `livou-mobile_livou-mobile` tool call per turn**, wait for its result, then decide the next step.
- If a multi-step sequence is completely deterministic (for example, tap an input coordinate then type text, or swipe and wait), group it into a single `mobile_batch_commands` call instead of firing parallel calls.
- An error that says the phone **did not carry out** the command means it is safe to send again. **Not confirmed** means it may have happened: take a screenshot first. The connector recovers by itself within about three minutes (ADR-0103).
- Never blindly replay a timed-out or interrupted write/tap call; re-inspect state first with `mobile_get_foreground_app` or `mobile_list_elements_on_screen`.

---

## 3. Text-First Observation vs Visual Screenshot

Prefer the Accessibility/View tree over screenshots for speed, accuracy, and token cost.

| Method | Latency & Cost | Use When |
|---|---|---|
| `mobile_list_elements_on_screen` | ~1–2s, lightweight text | **Default choice.** Navigation, reading labels/captions/stats/prices/commissions, finding exact tap coordinates, verifying dialogs or overlays. |
| `mobile_take_screenshot` / `mobile_save_screenshot` | Slower, image payload | **Visual-only needs:** inspecting video frames, product photos, burned-in subtitles, custom canvas charts, or diagnosing unknown visual blockers missing from the view tree. |

- **Logical coordinates:** `mobile_list_elements_on_screen` returns elements with `@ref`, `text`, `label`, `identifier`, `focused`, `at=x,y`, and `size=WxH` in **logical device pixels** (e.g. `1080x2340`). Compute tap centers directly from `at` + `size` (`x + W/2`, `y + H/2`).
- **Screenshot downscaling warning:** `mobile_take_screenshot` downscales images to fit transport limits (for example, `473x1025` on a `1080x2340` screen — roughly a `2.283x` scale factor). Do **not** pass raw pixel coordinates measured from a downscaled screenshot directly into `mobile_click_on_screen_at_coordinates`; always cross-check logical coordinates via `mobile_list_elements_on_screen` first, or multiply by `logicalWidth / screenshotWidth` and `logicalHeight / screenshotHeight` when tapping non-accessible canvas targets.

---

## 4. TikTok (`com.ss.android.ugc.trill` / `com.zhiliaoapp.musically`) Playbook

1. **Verify package before launch:** Call `mobile_list_apps({ device })` first. SEA/Indonesia phones typically install `com.ss.android.ugc.trill` (global builds use `com.zhiliaoapp.musically`). Launch with `mobile_launch_app({ device, packageName })`.
2. **Vertical feed swiping (`1080x2340` baseline):**
   - **Never omit `x, y`** on feed swipes — the default center (`y=1170`) often drags into the top header tabs (`Following` / `For You` / `Shop`) or triggers unintended pull-to-refresh.
   - **Next video (swipe up from lower third):**
     ```json
     { "device": "<id>", "direction": "up", "x": 540, "y": 1750, "distance": 1100 }
     ```
   - **Previous video (swipe down from upper-middle):**
     ```json
     { "device": "<id>", "direction": "down", "x": 540, "y": 650, "distance": 1100 }
     ```
   - For other screen resolutions, scale proportionally (`x ≈ 0.50 * W`, next-video `y ≈ 0.75 * H`, previous-video `y ≈ 0.28 * H`, `distance ≈ 0.47 * H`).
3. **Dismissing rewards, promo, or LIVE overlays:**
   - Call `mobile_list_elements_on_screen` and tap the explicit close (`Close` / `Tutup` / `X`) element if present.
   - If no close node is exposed, send a single `mobile_press_button({ device, button: "BACK" })`, then re-check `mobile_get_foreground_app` to ensure you did not exit TikTok.
4. **Reading creator, caption, and engagement stats (text-first):**
   - Inspect `mobile_list_elements_on_screen` directly instead of screenshotting:
     - Creator handle/title: `com.ss.android.ugc.trill:id/title`
     - Video caption & hashtags: `com.ss.android.ugc.trill:id/desc` (or adjacent description nodes)
     - Metrics & product anchor: read accessibility `label`/`text` on like, comment, bookmark/favorite, share, and yellow basket/product tag nodes.

---

## 5. Shopee (`com.shopee.id`) Playbook

1. **Verify package before launch:** Confirm `com.shopee.id` via `mobile_list_apps({ device })`, then call `mobile_launch_app({ device, packageName: "com.shopee.id" })`.
2. **Clear startup popups:** Shopee frequently displays splash promo banners or voucher modals on open. Inspect with `mobile_list_elements_on_screen` for a dismiss/close button; if unavailable, send `mobile_press_button({ device, button: "BACK" })` once and confirm `com.shopee.id` is still foreground.
3. **Product search & affiliate inspection:**
   - Call `mobile_list_elements_on_screen` to locate the search bar coordinate.
   - Tap the search field (`mobile_click_on_screen_at_coordinates`), wait for the focused input if Shopee transitions to a dedicated search screen, then send `mobile_type_keys({ device, text: "<query>", submit: true })`.
   - Read product title, price, rating/sold count, stock status, affiliate commission rate/amount, and affiliate link controls directly from `mobile_list_elements_on_screen`.
4. **Shopee Video & Shopee Live checks:**
   - Navigate via bottom tab coordinates from `mobile_list_elements_on_screen` (`Video` / `Live`).
   - Scroll vertical video/live feeds using the same lower-third swipe geometry as Section 4 (`x ≈ 0.50 * W`, `y ≈ 0.75 * H`, `distance ≈ 0.47 * H`) so top tabs and overlays are not accidentally triggered.
   - Only take a screenshot when verifying product imagery, visual layout, or live-stream overlays not exposed in the element tree.

---

## 6. Safety & Human Confirmation Gates (Mandatory)

1. **Verify account identity first:** Before any account-bound workflow (drafts, affiliate showcase/keranjang kuning, commissions, profile checks, or posting), navigate to the Profile/Me tab and confirm the active logged-in handle matches the account requested by the user.
2. **Pause and require explicit human confirmation before high-consequence or irreversible actions:**
   - Publishing, scheduling, editing, or deleting videos, stories, captions, or comments.
   - Editing profile bio, external links, username, login credentials, or account security settings.
   - Adding, pinning, or removing products in an affiliate showcase / yellow basket / Shopee affiliate collection.
   - Any cart checkout, payment, order placement, withdrawal, or financial action.
   - Note: revoking an MCP grant stops future tool calls only; it **cannot** undo an action already executed on the phone.
3. **Prohibited automation:** Never perform automated engagement farming or spam — no bulk scripted likes, mass follows/unfollows, or repetitive spam comments on third-party accounts.

---

## 7. Zero-Redeploy Live Calibration Playbook (Via `livou-mobile` MCP)

When an office Android phone fails to find a button (for example after a TikTok, Shopee, Instagram, or Facebook app update), any Agent connected to `https://affiliate.livougroup.com/api/agent-mcp/native` can calibrate the selector dictionary **live without editing code or redeploying**:

1. **Inspect current state & recent failures:** Call `livou_get_mobile_calibration` (no args) to see active overrides, all 19 calibratable selector roles, and the last 10 failed/uncertain mobile jobs (`failureCode`, `failureMessage`, `platform`, `deviceName`).
2. **Observe the real app screen (read-only):** Sequentially call `mobile_launch_app` and `mobile_list_elements_on_screen({ device, format: "json" })` (taking `mobile_take_screenshot` only if an unknown visual overlay is missing from the view tree). Never tap Publish/Post/Checkout during calibration.
3. **Dry-run test candidate overrides first:** Call `livou_diagnose_mobile_screen({ platform, elementsText, candidateRoles })` using plain button text (`"buat video"`), Android resource IDs (`"com.shopee.id:id/btn_record"`), exact labels (`"exact:Buat Video"`), or bounded safe regex (`"re:\\b(buat|rekam)\\b"`). Confirm the missing `matchedRoles` flag or `detectedHandle`/`detectedMetrics` turns `true` before saving.
4. **Save live to server database:** Call `livou_update_mobile_calibration({ platform, roles, packageNames?, notes, triggerAccountCheck? })`. All connected office Windows Connectors pull the updated `calibration` automatically on their next 15s poll cycle — zero redeploy and zero connector restart required.
5. **Rollback anytime:** Call `livou_reset_mobile_calibration({ platform, role? })` to revert to built-in defaults immediately.

## 8. Teaching a Phone Flow (ADR-0097)

Section 7 repairs a *selector* inside a built-in script. A **phone flow** is a whole step list that you find once and the office connector then replays without any AI. Available today: `upload_photos` on TikTok and Instagram (one photo or a carousel, ADR-0109); `upload_post` on Shopee, TikTok, Instagram and Facebook (fill in a video post up to the publish button) and `read_metrics` on Shopee (read views and engagement of a published post).

**Let the phone try first (ADR-0106).** The connector already knows steps that passed on other phones, so most phones, new models included, need no agent at all.

1. **Try:** `livou_try_phone_flow({ device, platform, kind })`. The connector replays the best known steps up to the publish button in about two minutes. Do not touch the phone.
2. **Wait:** `livou_get_phone_try({ runId })` holds the answer for up to 45 seconds. Call it again while the status is `queued` or `running`.
3. **Passed:** tell the user to check the last screen under `/accounts` → **Devices** → the phone → the platform, and press **Pakai versi ini**. Agents cannot switch a version on.
   **The phone asks for a permission** (camera, microphone, photos): never answer it. Tell the user what it asks and that the try continues by itself once they answer on the phone.
4. **Stopped at a step:** the answer names the step, lists every control that was on the screen, and shows a picture. Send only the correction: `livou_try_phone_flow({ ..., fix: [step] })`. The same id replaces a step; a new id goes after the step named in `after`, or else right before the step that failed, e.g. to close a popup. Send every correction you already know at once. If the same step stops twice in a row, explore by hand instead of guessing: a page may be lying over the right screen, so see what BACK reveals. `remove` drops steps this phone does not have.
5. **No `failedStep`:** the phone or the app stopped it (locked, not installed, logged out). Practice runs on whichever account is signed in, so no account has to be linked. Tell the user what `message` says; changing steps does not help.

**Write targets for the next phone too:** resource ID first, then the exact label in Indonesian and English. TikTok renames its IDs with every version, so add the label or `edittext`. Never use position, brand or screen size. A repair here is reused on every phone calibrated later.

**Exploring by hand** is only for a step whose control the list does not show. Phone commands take several seconds each: read a new screen once, and skip screenshots the list makes unnecessary.

1. **Start:** `livou_start_phone_flow({ device, platform, kind })`. The reply holds a `runId`, the steps to start from, a `samplePost` or `sampleUpload`, `phone.mobileToolDevice` for the `mobile_*` tools, and the rules.
2. **Report** with `livou_report_phone_flow_step`: `running` before a step, `ok` or `failed` after it, in plain Indonesian; the user watches this list live. If the reply contains `pausePhone`, stop touching the phone.
3. **Hand over** the step you found with `livou_try_phone_flow` and `fix`. `livou_save_phone_flow({ runId, steps, note })` stores a complete list instead when most steps are new.
4. **Stuck?** `livou_report_phone_flow_step({ runId, giveUp: true, message })` closes the session with a reason.

Reading flows only navigate and read. Steps that would like, follow, comment, buy, edit, or delete are rejected when saved and again on the phone.

For `upload_photos` (ADR-0109), on top of the rules below: open our own album (see below), turn on selecting several, then use one `pick_photos` step. Never select photos from another album: they are private. Its target is what to press on a single tile, such as the selection circle, and must match every tile. Set `firstPicked: true` when the app picked the newest photo by itself. Check the slide order on the last screen.

For `upload_post` (ADR-0098):
- Wait until `livou_get_phone_flows` shows `run.mediaReady: true`; the connector is copying the example video to the gallery.
- Begin every attempt with `mobile_terminate_app` and `mobile_launch_app`, exactly as the connector will.
- Practise with the caption and products of `sampleUpload`, but never write them into the steps. Only Shopee attaches products; mark those steps with `each: "product"`.
- **Never press the publish button.** Describe it in the last step with `publish`. During calibration the server refuses such taps, and every tap costs one extra screen read.
- Leave the app without saving a draft when you are done.
- Open our own album before picking (`buka-album`, `album-livou`). It is named after the account that posts, or `KontenUji` while exploring by hand, and holds only the media of this Content. Write its name as `exact:{album}` in a step. Everything else in the gallery is private.
- Pick the video by something a photo does not have, such as its duration label. The first tile of a mixed gallery can be a photo.
- Reopen the app after stopping halfway and press create once more: Instagram then offers the unfinished draft, and scheduled uploads meet the same question.
- Look for things the app adds by itself (TikTok lays a song over the video) and remove them in an optional step.
