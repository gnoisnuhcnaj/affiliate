import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PAGE_GROUPS, ALL_PAGE_KEYS, canAccessPage } from '@/lib/pages'

const source = readFileSync(new URL('../components/app-sidebar.tsx', import.meta.url), 'utf8')
describe('four sidebar sections', () => {
  it('opens mobile navigation on the left without moving the desktop rail', () => {
    expect(source).toContain('mobileSide="left"')
    expect(source).not.toContain('<Sidebar side="right"')
    expect(source).not.toContain('aria-label="Tutup navigasi"')
    expect(source).toContain('mobileReveal')
    expect(source).toContain('/livougroup-logo.png')
    expect(source).not.toContain('GalleryVerticalEnd')
    expect(source).toContain('onClick={() => setOpenMobile(false)}')
  })

  it('keeps navigation groups while governing Overview and Documentation too', () => {
    expect(PAGE_GROUPS.map(group => group.pages.map(page => page.key))).toEqual([
      ['/content', '/brand-product', '/uploaded'], ['/creator-space'], ['/auto-comment', '/hunting'], ['/accounts', '/team'],
    ])
    expect([...ALL_PAGE_KEYS].sort()).toEqual(['/', '/docs', '/accounts', '/auto-comment', '/brand-product', '/content', '/creator-space', '/hunting', '/team', '/uploaded'].sort())
    expect(source).toContain('index === 0 ? [OverviewItem] : []')
    expect(source).toContain('index === PAGE_GROUPS.length - 1 ? [DocsItem] : []')
  })

  it('renders automation placeholders as focusable non-navigation buttons so tooltips still work', () => {
    const disabledMatch = source.match(/\{item\.disabledReason\s*\?\s*\(?\s*(<SidebarMenuButton[\s\S]*?<\/SidebarMenuButton>)\s*\)?\s*:\s*\(?\s*<SidebarMenuButton/)
    expect(disabledMatch).not.toBeNull()
    const disabled = disabledMatch![1]
    expect(disabled).toContain('aria-disabled="true"')
    expect(disabled).toContain('aria-disabled:pointer-events-auto')
    expect(disabled).toContain('tooltip={`${item.label} — ${item.disabledReason}`}')
    expect(disabled).not.toMatch(/<Link|href=|onClick=|disabled=\{true\}/)
    expect(source).toContain("['/auto-comment', '/hunting'].includes(page.key)")
    expect(source).toContain("!!user && hasPagePermission(user, item.href, 'view')")
    expect(source).not.toContain('item.disabledReason || canAccessPage')
  })

  it('replaces Account icon but keeps normal destination links and existing page authority', () => {
    expect(source).toContain("'/accounts': ContactRound")
    expect(source).toContain("'/team': UsersRound")
    expect(source).toContain('<Link href={item.href} onClick={() => setOpenMobile(false)}>')
    expect(canAccessPage(['/content'], 'viewer', '/creator-space')).toBe(false)
    expect(canAccessPage(null, 'admin', '/hunting')).toBe(true)
  })
})
