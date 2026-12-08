import type { StaffRole } from '@/db/schema'

/**
 * Page registry (ADR-0011) — the dashboard pages governed by per-member access.
 * This module is pure so the same policy can be used by server gates and UI.
 */

export type PageKey = '/' | '/docs' | '/content' | '/brand-product' | '/uploaded' | '/creator-space' | '/auto-comment' | '/hunting' | '/accounts' | '/team'
export const PAGE_KEYS: PageKey[] = ['/', '/docs', '/content', '/brand-product', '/uploaded', '/creator-space', '/auto-comment', '/hunting', '/accounts', '/team']

function isPageKey(key: string): key is PageKey {
  return PAGE_KEYS.includes(key as PageKey)
}

export interface PageDef {
  key: PageKey
  label: string
}

export interface PageGroup {
  label: string
  pages: PageDef[]
}

export const PAGE_GROUPS: PageGroup[] = [
  {
    label: 'Workspace',
    pages: [
      { key: '/content', label: 'Content' },
      { key: '/brand-product', label: 'Brand Product' },
      { key: '/uploaded', label: 'Uploaded' },
    ],
  },
  {
    label: 'Creator',
    pages: [
      { key: '/creator-space', label: 'Creator Space' },
    ],
  },
  {
    label: 'Automation',
    pages: [
      { key: '/auto-comment', label: 'Auto Comment' },
      { key: '/hunting', label: 'Viral Hunting' },
    ],
  },
  {
    label: 'System',
    pages: [
      { key: '/accounts', label: 'Account' },
      { key: '/team', label: 'Team' },
    ],
  },
]

export const PAGE_ACCESS_GROUPS: PageGroup[] = [
  { label: 'Umum', pages: [{ key: '/', label: 'Overview' }, { key: '/docs', label: 'Documentation' }] },
  ...PAGE_GROUPS,
]

export const ALL_PAGE_KEYS: PageKey[] = PAGE_KEYS

export const PAGE_PERMISSIONS = ['hide', 'view', 'edit', 'manage'] as const
export type PagePermission = (typeof PAGE_PERMISSIONS)[number]
export type PagePermissions = Partial<Record<PageKey, PagePermission>>
export type AccountLevel = 'user' | 'admin' | 'founder'
export type SelectableAccountLevel = Exclude<AccountLevel, 'founder'>

export function isSelectableAccountLevel(value: unknown): value is SelectableAccountLevel {
  return value === 'user' || value === 'admin'
}

/** Resolve nullable legacy storage without granting privilege on unknown values. */
export function resolveAccountLevel(input: {
  storedAccountLevel: unknown
  legacyRole: StaffRole
  hasExplicitPermissionMap: boolean
}): AccountLevel {
  if (input.storedAccountLevel === 'user' || input.storedAccountLevel === 'admin') return input.storedAccountLevel
  if (input.storedAccountLevel != null) return 'user'
  return input.legacyRole === 'admin' && !input.hasExplicitPermissionMap ? 'admin' : 'user'
}

export interface PageAccessMember {
  role: StaffRole
  allowedPages?: string[] | null
  pagePermissions?: PagePermissions | null
  /** Resolved value; omitted is equivalent to the backward-compatible legacy role mapping. */
  accountLevel?: AccountLevel
}

export const DEFAULT_PAGE_PERMISSIONS: PagePermissions = {
  '/': 'view',
  '/content': 'view',
  '/brand-product': 'view',
}

const permissionRank: Record<PagePermission, number> = { hide: 0, view: 1, edit: 2, manage: 3 }
const pageAliases: Record<string, PageKey> = {
  '/freelance': '/creator-space',
  '/freelance-review': '/creator-space',
}

export function normalizePageKey(key: string): PageKey | string {
  return pageAliases[key] ?? key
}

/** Validate a stored/requested page map without silently discarding bad input. */
export function parsePagePermissions(value: unknown): { ok: true; permissions: PagePermissions } | { ok: false; error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'pagePermissions harus berupa objek' }
  }

  const permissions: PagePermissions = {}
  for (const [rawKey, rawPermission] of Object.entries(value)) {
    const key = normalizePageKey(rawKey)
    if (typeof key !== 'string' || !isPageKey(key)) return { ok: false, error: `Halaman tidak dikenal: ${rawKey}` }
    if (!(PAGE_PERMISSIONS as readonly unknown[]).includes(rawPermission)) {
      return { ok: false, error: `Izin halaman tidak valid: ${rawKey}` }
    }
    permissions[key as PageKey] = rawPermission as PagePermission
  }
  return { ok: true, permissions }
}

/**
 * Normalize a legacy page list before storage: aliases collapse, unknown values
 * are dropped, and an empty selection remains null for the legacy full-access
 * fallback. New explicit matrices use parsePagePermissions instead.
 */
export function normalizeAllowedPages(pages: string[] | null | undefined): string[] | null {
  if (!pages) return null
  const known = pages.map(normalizePageKey).filter(isPageKey)
  return known.length === 0 ? null : Array.from(new Set(known))
}

function legacyPermission(member: PageAccessMember, key: PageKey): PagePermission {

  const role = member.role
  if (role === 'admin') return 'manage'
  if (key === '/' || key === '/docs') return 'view'
  const allowedPages = member.allowedPages
  const isAllowed = !allowedPages || allowedPages.length === 0 || allowedPages.map(normalizePageKey).includes(key)

  if (!isAllowed) return 'hide'
  if (key === '/creator-space' && role !== 'editor') return 'hide'
  if (role === 'editor') return key === '/team' || key === '/accounts' ? 'view' : 'edit'
  return 'view'
}

/** Resolve one page's effective level; absent keys in an explicit map are Hide. */
export function getPagePermission(member: PageAccessMember, page: string): PagePermission {
  const normalizedKey = normalizePageKey(page)
  if (typeof normalizedKey !== 'string' || !isPageKey(normalizedKey)) return 'hide'
  const key = normalizedKey
  if (member.accountLevel === 'founder' || member.accountLevel === 'admin') return 'manage'
  if (member.accountLevel === 'user') {
    if (member.pagePermissions != null) return member.pagePermissions[key] ?? 'hide'
    return legacyPermission({ ...member, role: member.role === 'admin' ? 'viewer' : member.role }, key)
  }
  if (member.pagePermissions != null) return member.pagePermissions[key] ?? 'hide'
  return legacyPermission(member, key)
}

export function hasPagePermission(member: PageAccessMember, page: string, minimum: PagePermission): boolean {
  return permissionRank[getPagePermission(member, page)] >= permissionRank[minimum]
}

/** Returns the first page visible to the member, avoiding redirect loops. */
export function firstAccessiblePage(member: PageAccessMember): PageKey | null {
  return ALL_PAGE_KEYS.find((page) => hasPagePermission(member, page, 'view')) ?? null
}

/** Build a complete, deterministic permission map for APIs and revision tokens. */
export function resolvePagePermissions(member: PageAccessMember): Record<PageKey, PagePermission> {
  return Object.fromEntries(ALL_PAGE_KEYS.map((page) => [page, getPagePermission(member, page)])) as Record<PageKey, PagePermission>
}

export function pagePermissionsRevision(permissions: Record<PageKey, PagePermission>): string {
  return JSON.stringify(Object.fromEntries(ALL_PAGE_KEYS.map((page) => [page, permissions[page as PageKey]])))
}

export function canManageDeviceConnections(member: PageAccessMember & { canManageDeviceConnections?: boolean }): boolean {
  return hasPagePermission(member, '/accounts', 'manage') && (member.accountLevel === 'founder' ||
    (member.accountLevel === 'admin' && member.canManageDeviceConnections === true))
}

export function accountAccessRevision(storedAccountLevel: unknown, accountLevel: SelectableAccountLevel, permissions: Record<PageKey, PagePermission>, deviceGrant = false): string {
  return JSON.stringify({ storedAccountLevel: storedAccountLevel ?? null, accountLevel, deviceGrant, pagePermissions: JSON.parse(pagePermissionsRevision(permissions)) as Record<PageKey, PagePermission> })
}

/** Configured User matrix, never the effective all-Manage Admin/Founder view. */
export function resolveConfiguredUserPermissions(member: PageAccessMember): Record<PageKey, PagePermission> {
  const userRole = member.role === 'admin' ? 'viewer' : member.role
  return resolvePagePermissions({ ...member, role: userRole, accountLevel: 'user' })
}

export function hasVisiblePage(permissions: PagePermissions): boolean {
  return Object.values(permissions).some((permission) => permission !== undefined && permission !== 'hide')
}

export function validateCompletePagePermissions(value: unknown): { ok: true; permissions: Record<PageKey, PagePermission> } | { ok: false; error: string } {
  const parsed = parsePagePermissions(value)
  if (!parsed.ok) return parsed
  const missingPage = ALL_PAGE_KEYS.find((page) => parsed.permissions[page as PageKey] === undefined)
  if (missingPage) return { ok: false, error: `Izin halaman wajib diisi: ${missingPage}` }
  const permissions = parsed.permissions as Record<PageKey, PagePermission>
  if (!hasVisiblePage(permissions)) return { ok: false, error: 'Setidaknya satu halaman harus dapat dilihat' }
  return { ok: true, permissions }
}

/**
 * Backward-compatible page visibility helper. Existing callers retain their
 * three-argument contract; new callers can pass a member or explicit map.
 */
export function canAccessPage(member: PageAccessMember, page: string): boolean
export function canAccessPage(
  allowedPages: string[] | null | undefined,
  role: StaffRole,
  key: string,
  pagePermissions?: PagePermissions | null,
  accountLevel?: AccountLevel,
): boolean
export function canAccessPage(
  allowedPagesOrMember: string[] | null | undefined | PageAccessMember,
  roleOrPage: StaffRole | string,
  legacyKey?: string,
  pagePermissions?: PagePermissions | null,
  accountLevel?: AccountLevel,
): boolean {
  if (!Array.isArray(allowedPagesOrMember) && allowedPagesOrMember !== null && typeof allowedPagesOrMember === 'object') {
    return hasPagePermission(allowedPagesOrMember, roleOrPage, 'view')
  }

  const allowedPages = allowedPagesOrMember as string[] | null | undefined
  const role = roleOrPage as StaffRole
  const key = normalizePageKey(legacyKey ?? '')
  const member: PageAccessMember = { role, allowedPages, pagePermissions, accountLevel }
  if (pagePermissions != null || accountLevel !== undefined) return hasPagePermission(member, key, 'view')

  // Preserve the historical three-argument behavior for unregistered keys.
  if (role === 'admin' || key === '/' || key === '/docs' || typeof key !== 'string' || !isPageKey(key)) return true
  return hasPagePermission(member, key, 'view')
}

/**
 * May this member edit a product's affiliate links?
 *
 * Lives here — not in api-auth-middleware — because both server gates and
 * client forms import it. The affiliate-link grant remains an additional
 * entitlement alongside the owning page's permission.
 */
export function canEditAffiliateLinks(member: PageAccessMember & {
  canManageAffiliateLinks?: boolean
}): boolean {
  if (!hasPagePermission(member, '/brand-product', 'edit')) return false
  if (member.accountLevel === 'founder') return true
  if (member.accountLevel === undefined && member.pagePermissions == null && member.role === 'admin') return true
  return member.canManageAffiliateLinks === true
}
