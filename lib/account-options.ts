/** Minimal registry-row shape the pickers need (from GET /api/accounts JSON). */
export interface RegistryAccountRef {
  id: string
  username: string
  platform: string
  archivedAt: string | null
}

export interface PickerAccountOption {
  id: string
  name: string
  platform: string
}

/**
 * Whether a registry row's platform matches the one a caller is looking for.
 *
 * Case-insensitive for the same reason `toAccountOptions` is: rows written
 * before normalisation existed can say "Tiktok", and a caller filtering with
 * `===` would silently drop them. Use this instead of comparing the string
 * directly — the filter reads the same either way, but only one of them keeps
 * working for accounts that already exist.
 */
export function samePlatform(actual: string, expected: string): boolean {
  return actual.toLowerCase() === expected.toLowerCase()
}

/**
 * Registry Akun rows → picker options. Archived rows are never selectable
 * (ADR-0009); pass `platforms` to restrict owners, e.g. commission link
 * owners use AFFILIATE_PLATFORMS from '@/db/schema' ('shopee' | 'tiktok').
 *
 * The platform comparison is CASE-INSENSITIVE, deliberately. The registry
 * column is free text and rows written before `normalizePlatform` existed can
 * carry "Tiktok" — a row like that is invisible to an exact match, so the
 * account simply never appears in any picker while looking perfectly healthy on
 * /accounts. Normalising on write stops new rows from being spelled that way;
 * this keeps the ones already stored usable without a data migration.
 */
export function toAccountOptions(rows: RegistryAccountRef[], platforms?: readonly string[]): PickerAccountOption[] {
  return rows
    .filter((a) => !a.archivedAt && (!platforms || platforms.some((p) => samePlatform(a.platform, p))))
    .map((a) => ({ id: a.id, name: a.username, platform: a.platform }))
}

/**
 * The only platform a username may be born on.
 *
 * Auto Schedule copies a Content FROM its TikTok Unggahan onto every other
 * platform that holds an Akun with the same username (sameIdentity in
 * lib/auto-schedule.ts). A username that does not exist on TikTok can never
 * be a source, so letting another platform invent one would register an Akun
 * the queue can never reach.
 */
export const USERNAME_SOURCE_PLATFORM = 'tiktok'

/**
 * Usernames worth offering when registering an Akun on `platform`.
 *
 * Only active TikTok usernames qualify — that is the identity being extended.
 * A username the chosen platform already holds on an ACTIVE row is left out,
 * because that is the only row the server rejects as a duplicate. An archived
 * row does not count: registering again beside it is allowed.
 *
 * TikTok itself gets nothing to pick. It is where a username is born, so the
 * names it already holds are exactly the duplicates, and the only thing left
 * to do there is type a new one.
 */
export function usernamesForPlatform(rows: RegistryAccountRef[], platform: string): string[] {
  const chosen = platform.trim().toLowerCase()
  if (!chosen || chosen === USERNAME_SOURCE_PLATFORM) return []

  const taken = new Set(
    rows
      .filter((row) => !row.archivedAt && samePlatform(row.platform, chosen))
      .map((row) => row.username.trim().toLowerCase()),
  )

  const seen = new Set<string>()
  const offered: string[] = []
  for (const row of rows) {
    if (row.archivedAt || !samePlatform(row.platform, USERNAME_SOURCE_PLATFORM)) continue
    const key = row.username.trim().toLowerCase()
    if (!key || taken.has(key) || seen.has(key)) continue
    seen.add(key)
    offered.push(row.username.trim())
  }
  return offered.sort((a, b) => a.localeCompare(b))
}

/**
 * A handle as the operator should read it: exactly one `@`.
 *
 * The registry stores the handle the way its platform writes it — Threads and
 * Instagram include the `@`, TikTok and Shopee do not. Prepending one blindly
 * therefore produced `@@livoudummy` on TikTok (measured 2026-09-26), and the
 * alternative, stripping it everywhere, would hide the `@` on the platforms
 * that carry it as part of the name. Normalizing once here keeps every screen
 * showing the same handle for the same account.
 */
export function accountHandle(username: string): string {
  const trimmed = username.trim()
  if (trimmed === '') return ''
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`
}
