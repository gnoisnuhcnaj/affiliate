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
 * Registry Akun rows → picker options. Archived rows are never selectable
 * (ADR-0009); pass `platforms` to restrict owners, e.g. commission link
 * owners use AFFILIATE_PLATFORMS from '@/db/schema' ('shopee' | 'tiktok').
 */
export function toAccountOptions(rows: RegistryAccountRef[], platforms?: readonly string[]): PickerAccountOption[] {
  return rows
    .filter((a) => !a.archivedAt && (!platforms || platforms.includes(a.platform)))
    .map((a) => ({ id: a.id, name: a.username, platform: a.platform }))
}
