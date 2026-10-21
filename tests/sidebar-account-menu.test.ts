import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const source = readFileSync(new URL('../components/nav-user.tsx', import.meta.url), 'utf8')
const sidebar = readFileSync(new URL('../components/app-sidebar.tsx', import.meta.url), 'utf8')

describe('sidebar avatar account menu', () => {
  it('uses one accessible avatar trigger with appearance and real logout', () => {
    expect(source).toContain('<DropdownMenuTrigger asChild>')
    expect(source).toContain('aria-label="Menu akun"')
    expect(source).toContain('DropdownMenuRadioGroup value={selectedTheme}')
    for (const value of ['light', 'dark', 'system']) expect(source).toContain(`value: '${value}'`)
    expect(source).not.toContain('Settings')
    expect(source).toContain("fetch('/api/auth/logout', { method: 'POST' })")
    expect(source).toContain('if (logoutPending.current) return')
    expect(source.indexOf('if (!response.ok)')).toBeLessThan(source.indexOf('clearCurrentUserCache()'))
    expect(source).toContain("router.replace('/login')")
    expect(sidebar).not.toContain('tooltip="Ganti tema"')
    expect(sidebar).not.toContain('tooltip="Keluar"')
  })
  it('removes the personal settings dialog without changing theme behavior', () => {
    expect(source).not.toContain('<Dialog')
    expect(source).not.toContain('settingsOpen')
    expect(source).not.toContain("href=\"/settings\"")
    expect(source).not.toContain('resolvedTheme')
  })
})
