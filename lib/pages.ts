import type { StaffRole } from '@/db/schema'

/**
 * Page registry (ADR-0011) — the governed dashboard pages a staff member can
 * be granted or denied. Pure data + pure logic, safe to import from both
 * server (validation, page guard) and client bundles (sidebar, dialog).
 *
 * Keys are nav hrefs. `/` (Overview) and `/docs` (public) are deliberately
 * NOT governed: the guard's `redirect('/')` fallback must always be reachable.
 */

export interface PageDef {
  key: string
  label: string
}

export interface PageGroup {
  label: string
  pages: PageDef[]
}

export const PAGE_GROUPS: PageGroup[] = [
  {
    label: 'Operasi',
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
    label: 'Automasi',
    pages: [
      { key: '/auto-comment', label: 'Auto Comment' },
      { key: '/hunting', label: 'Viral Hunting' },
    ],
  },
  {
    label: 'Sistem',
    pages: [
      { key: '/accounts', label: 'Account' },
      { key: '/team', label: 'Team' },
    ],
  },
]

export const ALL_PAGE_KEYS: string[] = PAGE_GROUPS.flatMap((g) => g.pages.map((p) => p.key))

/**
 * Normalize a client-supplied page list before store: drop unknown keys,
 * dedupe, and collapse empty to null (= full access). `[]` is never stored —
 * a member who sees nothing is a redirect dead-end; removing all access is
 * what archiving is for.
 */
export function normalizeAllowedPages(pages: string[] | null | undefined): string[] | null {
  if (!pages) return null
  const known = pages.map((key) => ['/freelance', '/freelance-review'].includes(key) ? '/creator-space' : key).filter((k) => ALL_PAGE_KEYS.includes(k))
  return known.length === 0 ? null : Array.from(new Set(known))
}

/**
 * Pure access rule — testable without next/headers. Admins always pass
 * (they grant/revoke; prevents self-lockout). Ungoverned keys (Overview,
 * /docs, anything unknown) always pass. Null list = unrestricted.
 */
export function canAccessPage(
  allowedPages: string[] | null | undefined,
  role: StaffRole,
  key: string,
): boolean {
  if (key === '/freelance' || key === '/freelance-review') key = '/creator-space'
  if (role === 'admin') return true
  if ((key === '/creator-space') && role !== 'editor') return false
  if (!ALL_PAGE_KEYS.includes(key)) return true
  if (!allowedPages || allowedPages.length === 0) return true
  return allowedPages.includes(key) || (key === '/creator-space' && (allowedPages.includes('/freelance-review') || allowedPages.includes('/freelance')))
}

/**
 * May this member edit a product's affiliate links?
 *
 * Lives here — not in api-auth-middleware — because BOTH halves import it: the
 * server gate (requireAffiliateLinkAccess) and the client form that hides the
 * fields. api-auth-middleware pulls in next/headers and the DB, so importing
 * it from a component would drag server modules into the browser bundle.
 *
 * Sharing one predicate keeps them from drifting: if the UI computed its own
 * condition, the form would show fields whose submit is then refused 403.
 */
export function canEditAffiliateLinks(member: {
  role: StaffRole
  canManageAffiliateLinks?: boolean
}): boolean {
  // Admins grant the permission, so they must never be locked out of it.
  if (member.role === 'admin') return true
  if (member.role !== 'editor') return false
  // A missing flag is not permission — older/partial payloads must stay closed.
  return member.canManageAffiliateLinks === true
}
