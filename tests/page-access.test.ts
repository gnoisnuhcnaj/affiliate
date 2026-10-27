import { describe, expect, it } from 'vitest'
import { createTestDb } from './helpers/test-db'
import { createTeamMember, getActiveStaffMember, updateTeamMember } from '@/lib/api-team'
import { ALL_PAGE_KEYS, canAccessPage, firstAccessiblePage, getPagePermission, hasPagePermission, normalizeAllowedPages, resolvePagePermissions } from '@/lib/pages'

describe('normalizeAllowedPages', () => {
  it('drops unknown keys and dedupes', () => {
    expect(normalizeAllowedPages(['/content', '/nope', '/content', '/team'])).toEqual(['/content', '/team'])
  })

  it('collapses empty/unknown-only to null (full access) — [] is never stored', () => {
    expect(normalizeAllowedPages([])).toBeNull()
    expect(normalizeAllowedPages(['/unknown'])).toBeNull()
  })

  it('passes null/undefined through as null', () => {
    expect(normalizeAllowedPages(null)).toBeNull()
    expect(normalizeAllowedPages(undefined)).toBeNull()
  })
})

describe('canAccessPage', () => {
  const restricted = ['/content', '/team']

  it('admins always pass — even restricted, even unknown keys', () => {
    expect(canAccessPage(restricted, 'admin', '/hunting')).toBe(true)
    expect(canAccessPage([], 'admin', '/anything')).toBe(true)
  })

  it('ungoverned keys always pass (Overview, /docs, unknown)', () => {
    expect(canAccessPage(restricted, 'viewer', '/')).toBe(true)
    expect(canAccessPage(restricted, 'viewer', '/docs')).toBe(true)
    expect(canAccessPage(restricted, 'viewer', '/whatever')).toBe(true)
  })

  it('null or empty list = full access', () => {
    expect(canAccessPage(null, 'viewer', '/content')).toBe(true)
    expect(canAccessPage(undefined, 'viewer', '/hunting')).toBe(true)
    expect(canAccessPage([], 'viewer', '/team')).toBe(true)
  })

  it('grants listed pages and denies unlisted ones', () => {
    expect(canAccessPage(restricted, 'editor', '/content')).toBe(true)
    expect(canAccessPage(restricted, 'editor', '/team')).toBe(true)
    expect(canAccessPage(restricted, 'viewer', '/hunting')).toBe(false)
    expect(canAccessPage(restricted, 'viewer', '/accounts')).toBe(false)
  })

  it('preserves legacy Creator Space grants without admitting viewers', () => {
    expect(canAccessPage(['/freelance'], 'editor', '/creator-space')).toBe(true)
    expect(canAccessPage(['/freelance-review'], 'editor', '/creator-space')).toBe(true)
    expect(canAccessPage(['/creator-space'], 'editor', '/freelance')).toBe(true)
    expect(canAccessPage(null, 'viewer', '/creator-space')).toBe(false)
    expect(canAccessPage(null, 'viewer', '/freelance')).toBe(false)
    expect(normalizeAllowedPages(['/freelance', '/freelance-review'])).toEqual(['/creator-space'])
  })
  it('governed keys match ALL_PAGE_KEYS exactly', () => {
    for (const key of ALL_PAGE_KEYS) {
      expect(canAccessPage([], 'viewer', key)).toBe(key !== '/creator-space')
      const legacyExpected = key === '/' || key === '/docs' || key === '/content'
      expect(canAccessPage(['/content'], 'viewer', key)).toBe(legacyExpected)
    }
  })

  it('resolves permission levels and first visible route from complete maps', () => {
    const member = { role: 'viewer' as const, pagePermissions: { '/': 'hide' as const, '/docs': 'view' as const, '/content': 'edit' as const } }
    expect(getPagePermission(member, '/content')).toBe('edit')
    expect(hasPagePermission(member, '/content', 'edit')).toBe(true)
    expect(hasPagePermission(member, '/content', 'manage')).toBe(false)
    expect(firstAccessiblePage(member)).toBe('/docs')
    expect(resolvePagePermissions(member)['/team']).toBe('hide')
  })

  it('keeps all legacy admin pages at Manage while restricting explicit Admin maps', () => {
    const legacyAdmin = resolvePagePermissions({ role: 'admin', allowedPages: ['/content'] })
    expect(Object.values(legacyAdmin).every(permission => permission === 'manage')).toBe(true)
    expect(canAccessPage(null, 'admin', '/hunting', { '/hunting': 'hide' })).toBe(false)
  })
})

describe('allowedPages round-trip through the DB', () => {
  it('createTeamMember defaults to null (full access)', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Rina', type: 'human' })
    const member = await getActiveStaffMember(db, id!)
    expect(member?.allowedPages).toBeNull()
  })

  it('updateTeamMember stores a list and getActiveStaffMember reads it back', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Editor', type: 'human', role: 'editor' })

    await updateTeamMember(db, id!, { allowedPages: ['/content', '/hunting'] })
    expect((await getActiveStaffMember(db, id!))?.allowedPages).toEqual(['/content', '/hunting'])

    // Unknown keys silently filtered; dedupe applied
    await updateTeamMember(db, id!, { allowedPages: ['/content', '/nope', '/content'] })
    expect((await getActiveStaffMember(db, id!))?.allowedPages).toEqual(['/content'])

    // [] and null both collapse back to full access
    await updateTeamMember(db, id!, { allowedPages: [] })
    expect((await getActiveStaffMember(db, id!))?.allowedPages).toBeNull()
    await updateTeamMember(db, id!, { allowedPages: null })
    expect((await getActiveStaffMember(db, id!))?.allowedPages).toBeNull()
  })

  it('createTeamMember normalizes the incoming list', async () => {
    const db = await createTestDb()
    const id = await createTeamMember(db, { name: 'Rina', type: 'human', allowedPages: ['/team', [] as never].flat() })
    expect((await getActiveStaffMember(db, id!))?.allowedPages).toEqual(['/team'])

    const id2 = await createTeamMember(db, { name: 'Sari', type: 'human', allowedPages: [] })
    expect((await getActiveStaffMember(db, id2!))?.allowedPages).toBeNull()
  })
})
