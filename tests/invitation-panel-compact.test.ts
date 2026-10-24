import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const source = readFileSync(new URL('../components/invitation-management-panel.tsx', import.meta.url), 'utf8')

describe('compact invitation creation', () => {
  it('only creates and copies links without listing or revoking invitations', () => {
    expect(source).toContain("method: 'POST'")
    expect(source).toContain('copyInvitationLink(link.url')
    expect(source).not.toContain("method: 'DELETE'")
    expect(source).not.toContain('InvitationRecord')
    expect(source).not.toContain('Menunggu pendaftaran')
    expect(source).not.toContain('Cabut')
    expect(source).not.toContain("cache: 'no-store'")
  })
})
