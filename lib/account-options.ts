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
