/** Shared client-side API base paths (kept out of UI components). */
export const ACCOUNTS_API = '/api/accounts'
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
