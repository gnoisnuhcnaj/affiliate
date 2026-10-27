import { describe, expect, it } from 'vitest'
import { ALL_PAGE_KEYS, canAccessPage, firstAccessiblePage, getPagePermission, hasPagePermission, normalizeAllowedPages, resolvePagePermissions } from '@/lib/pages'

/**
 * ADR-0011 governs which pages a staff member may OPEN. `canAccessPage` is the
 * whole rule and is pure — it is the server-side counterpart of the sidebar
 * filter, so a bug here is a security bug (either a lockout or a leak).
 */
describe('canAccessPage', () => {
  it('lets an admin through every page, even one not in its list', () => {
    // Prevents self-lockout: admins grant/revoke access, so they can never be
    // denied by their own allowedPages.
    for (const key of ['/content', '/team', '/hunting']) {
      expect(canAccessPage([], 'admin', key)).toBe(true)
      expect(canAccessPage(['/content'], 'admin', key)).toBe(true)
      expect(canAccessPage(null, 'admin', key)).toBe(true)
    }
  })

  it('treats a null or empty list as unrestricted for non-admins', () => {
    expect(canAccessPage(null, 'editor', '/content')).toBe(true)
    expect(canAccessPage([], 'viewer', '/team')).toBe(true)
  })

  it('restricts a non-admin to its own list', () => {
    const allowed = ['/content', '/uploaded']
    expect(canAccessPage(allowed, 'editor', '/content')).toBe(true)
    expect(canAccessPage(allowed, 'editor', '/uploaded')).toBe(true)
    expect(canAccessPage(allowed, 'editor', '/auto-comment')).toBe(false)
    expect(canAccessPage(allowed, 'viewer', '/team')).toBe(false)
  })

  it('keeps legacy Overview and Documentation visible, while unknown routes remain outside the registry', () => {
    expect(canAccessPage(['/content'], 'viewer', '/')).toBe(true)
    expect(canAccessPage(['/content'], 'viewer', '/docs')).toBe(true)
    expect(canAccessPage(['/content'], 'viewer', '/halaman-asing')).toBe(true)
  })

  it('applies explicit Hide/View/Edit/Manage levels including Overview and Documentation', () => {
    const member = { role: 'viewer' as const, pagePermissions: { '/': 'hide' as const, '/docs': 'view' as const, '/content': 'edit' as const, '/team': 'manage' as const } }
    expect(getPagePermission(member, '/')).toBe('hide')
    expect(getPagePermission(member, '/docs')).toBe('view')
    expect(hasPagePermission(member, '/content', 'edit')).toBe(true)
    expect(hasPagePermission(member, '/content', 'manage')).toBe(false)
    expect(hasPagePermission(member, '/team', 'manage')).toBe(true)
    expect(firstAccessiblePage(member)).toBe('/docs')
    expect(resolvePagePermissions(member)['/accounts']).toBe('hide')
  })

  it('lets only verified Founder identity bypass an explicit permission map', () => {
    const admin = { role: 'admin' as const, pagePermissions: { '/': 'hide' as const } }
    expect(canAccessPage(admin, '/')).toBe(false)
    expect(canAccessPage({ ...admin, accountLevel: 'founder' }, '/')).toBe(true)
  })
})

describe('normalizeAllowedPages', () => {
  it('collapses null/empty to null (= full access), never to []', () => {
    // `[]` is deliberately never stored: a member who sees nothing is a
    // redirect dead-end. Removing all access is what archiving is for.
    expect(normalizeAllowedPages(null)).toBeNull()
    expect(normalizeAllowedPages(undefined)).toBeNull()
    expect(normalizeAllowedPages([])).toBeNull()
    expect(normalizeAllowedPages(['/halaman-asing'])).toBeNull()
  })

  it('drops unknown keys but keeps the rest', () => {
    expect(normalizeAllowedPages(['/content', '/halaman-asing'])).toEqual(['/content'])
  })

  it('dedupes while preserving first-seen order', () => {
    expect(normalizeAllowedPages(['/team', '/content', '/team'])).toEqual(['/team', '/content'])
  })

  it('round-trips every governed key', () => {
    expect(normalizeAllowedPages(ALL_PAGE_KEYS)).toEqual(ALL_PAGE_KEYS)
  })
})

describe('page registry', () => {
  it('has no duplicate keys — a duplicate would double-list in the picker', () => {
    expect(new Set(ALL_PAGE_KEYS).size).toBe(ALL_PAGE_KEYS.length)
  })

  it('governs Overview and Documentation without duplicating navigation groups', () => {
    expect(ALL_PAGE_KEYS).toContain('/')
    expect(ALL_PAGE_KEYS).toContain('/docs')
  })
})
