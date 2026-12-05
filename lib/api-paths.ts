/** Shared client-side API base paths (kept out of UI components). */
export const ACCOUNTS_API = '/api/accounts'
/** Canonical dashboard API for `/uploaded` (`/api/unggahan` stays a thin compatibility shim). */
export const UPLOADED_API = '/api/uploaded'
export const SETTINGS_CAPTION_API = '/api/settings/caption'
/** The publication engine's queue routes (ADR-0021) — the Workspace drives them. */
export const AUTO_SCHEDULE_API = '/api/auto-schedule'
/**
 * Publishing engines (ADR-0035) — the catalogue, their API keys, and the
 * accounts they can post as.
 *
 * Named rather than inlined for the reason the Workspace routes below are: a
 * path change that half-lands is a runtime bug no type-checker sees.
 */
export const AUTOMATE_TOOLS_API = '/api/automate-tools'
/**
 * In-app authorisation of a tool (ADR-0036). `start` returns the code a human
 * approves; `poll` asks whether they did. The deviceCode travels between them
 * through the browser — the server keeps nothing (see lib/api-automate-tools.ts).
 *
 * These are BARE — no `/api/automate-tools` prefix on their own. The dynamic
 * segment `[providerId]` sits BETWEEN the two (the routes are
 * `/[providerId]/connect` and `/[providerId]/connect/poll`), so composing a path
 * that puts `/connect` first builds a URL that matches no route and 404s. The
 * caller must interpolate the provider between the two halves.
 *
 * Kept as two halves rather than one template because the provider id has to go
 * in the middle; a single constant would have hidden that.
 */
export const AUTOMATE_TOOLS_CONNECT_API = 'connect'
export const AUTOMATE_TOOLS_CONNECT_POLL_API = 'connect/poll'
/** Workspace list (ADR-0028) — the whole library with a chip state per platform. */
export const WORKSPACE_API = '/api/workspace'
/**
 * The routes the Workspace uses. Named rather than inlined so a path change
 * cannot half-land — a lesson this repo has already paid for once (rename
 * photos→contents, three runtime bugs).
 */
export const AUTO_SCHEDULE_PUBLICATIONS_API = `${AUTO_SCHEDULE_API}/publications`
export const AUTO_SCHEDULE_APPROVE_API = `${AUTO_SCHEDULE_API}/approve`
export const AUTO_SCHEDULE_AUTO_POST_API = `${AUTO_SCHEDULE_API}/auto-post`
export const AUTO_SCHEDULE_BACKFILL_API = `${AUTO_SCHEDULE_API}/backfill-tiktok`
/** Rebuilds the queue from current data — needed after the identity changes. */
export const AUTO_SCHEDULE_REFRESH_API = `${AUTO_SCHEDULE_API}/refresh`
/** Active failed / uncertain upload stages for dashboard badges, filters, and real-time toasts. */
export const AUTO_SCHEDULE_FAILURE_ALERTS_API = `${AUTO_SCHEDULE_API}/failure-alerts`
/** Delayed TikTok shopping cart queue & scheduling API. */
export const AUTO_SCHEDULE_TIKTOK_CART_API = `${AUTO_SCHEDULE_API}/tiktok-cart`
/** Schedule all uncompleted Mobile MCP platforms for one Content inside a 1-hour account block. */
export const AUTO_SCHEDULE_ALL_API = `${AUTO_SCHEDULE_API}/schedule-all`
/** Automatically reschedule a failed/missed mobile upload or cart job to the next free HP block. */
export const AUTO_SCHEDULE_SMART_RESCHEDULE_API = `${AUTO_SCHEDULE_API}/smart-reschedule`
/** Cancel an unclaimed scheduled Mobile MCP upload or delayed TikTok cart job. */
export const AUTO_SCHEDULE_CANCEL_API = `${AUTO_SCHEDULE_API}/cancel-schedule`
/** Resolve a `Perlu Cek HP` (unknown) mobile upload or cart job as published or reset. */
export const AUTO_SCHEDULE_RESOLVE_UNKNOWN_API = `${AUTO_SCHEDULE_API}/resolve-unknown`
/** Unified upcoming HP schedule and execution history feed for `/content`. */
export const AUTO_SCHEDULE_MOBILE_TIMELINE_API = `${AUTO_SCHEDULE_API}/mobile-timeline`
/** Multi-HP 7-day visual grid and weekly batch content planner API for `/content`. */
export const AUTO_SCHEDULE_WEEKLY_PLANNER_API = `${AUTO_SCHEDULE_API}/weekly-planner`
