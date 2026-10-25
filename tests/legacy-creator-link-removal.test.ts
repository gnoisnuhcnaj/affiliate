import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

describe('retired legacy Creator linking', () => {
  it('removes the legacy UI, route and helper rather than leaving a hidden mutation', () => {
    for (const file of ['components/team-creator-link-dialog.tsx', 'app/api/team/creator-link/route.ts', 'lib/team-creator-link.ts']) {
      expect(existsSync(new URL(`../${file}`, import.meta.url))).toBe(false)
    }
    expect(source('components/team-tabs.tsx')).not.toContain('TeamCreatorLinkDialog')
    expect(source('components/creator-portal-management-panel.tsx')).not.toContain('team-creator-linked')
  })

  it('preserves both Team tabs and normal account management panels', () => {
    const tabs = source('components/team-tabs.tsx')
    expect(tabs).toContain('<TeamPanel title="" />')
    expect(tabs).toContain('<CreatorPortalManagementPanel />')
    expect(tabs).toContain('<TabsTrigger value="staff">Staff</TabsTrigger>')
    expect(tabs).toContain('<TabsTrigger value="creator">Creator</TabsTrigger>')
  })
})
