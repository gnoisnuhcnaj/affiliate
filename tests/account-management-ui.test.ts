import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { verifyPasswordHash } from '../lib/staff-auth'
import {
  isValidAccountEmail,
  isValidAccountPassword,
  type AccountManagement,
  type ManagedAccountAuth,
} from '../components/account-management-types'

const source = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')

describe('account management UI contracts', () => {
  it('validates real-looking email and 12–256 character passwords', () => {
    expect(isValidAccountEmail('owner@example.com')).toBe(true)
    expect(isValidAccountEmail('owner@localhost')).toBe(false)
    expect(isValidAccountPassword('x'.repeat(11))).toBe(false)
    expect(isValidAccountPassword('x'.repeat(12))).toBe(true)
    expect(isValidAccountPassword('x'.repeat(256))).toBe(true)
    expect(isValidAccountPassword('x'.repeat(257))).toBe(false)
  })

  it('keeps supabase password policy distinct from and excluded by legacy hash verification', () => {
    expect(isValidAccountPassword('supabase-password')).toBe(true)
    expect(verifyPasswordHash('supabase-password', 'supabase-managed')).toBe(false)
  })

  it('accepts the shared capability and enrollment status response shape', () => {
    const management: AccountManagement = { provider: 'supabase', canManage: true, currentStaffId: 'owner' }
    const auth: ManagedAccountAuth = { state: 'uncertain', operationId: 'op-1', identityId: 'identity-1' }
    expect(management.provider).toBe('supabase')
    expect(auth.operationId).toBe('op-1')
  })

  it('keeps profile saves separate from reset password and removes migration UI', () => {
    const team = source('team-member-dialog.tsx')
    const freelancer = source('freelancer-management-panel.tsx')
    const teamPanel = source('team-panel.tsx')
    const reset = source('account-password-reset-dialog.tsx')
    expect(teamPanel).not.toContain('AuthMigrationDialog')
    expect(teamPanel).not.toContain('Login Auth')
    expect(team).toContain("fetch(`/api/team/${member.id}/login`")
    expect(team).not.toContain("fetch(`/api/team/${member.id}/password`")
    expect(freelancer).toContain('expectedRevision: editing.revision')
    expect(freelancer).toContain('const profileOnly = !!editing && (accountManagement.provider === \'supabase\' || !legacyCredentials)')
    expect(reset).toContain("method: 'POST'")
    expect(reset).toContain('body: JSON.stringify({ password })')
    expect(reset).toContain('await refreshAfterAmbiguous()')
    expect(reset).toContain("auth?.state === 'uncertain' && auth.canReset === true && Boolean(auth.identityId)")
  })

  it('retains ambiguous create blocking across dialog reopens and keeps passwords ephemeral', () => {
    const team = source('team-member-dialog.tsx')
    const creator = source('freelancer-management-panel.tsx')
    expect(team).toContain('setBlockedCreateUsername(normalized)')
    expect(team).toContain('Operasi sebelumnya masih dapat diselesaikan; jangan ulangi pembuatan akun.')
    expect(team).toContain("finally {\n      setPassword('')")
    expect(team).toContain('onOpenChange(false)')
    expect(creator).toContain('if (saving) return')
    expect(creator).toContain('setCreateBlockReason(\'Belum ada akun tercatat. Operasi sebelumnya masih dapat selesai; jangan ulangi pembuatan akun.\')')
    expect(creator).toContain('if (blockedCreateUsername) setUsername(blockedCreateUsername)')
    expect(creator).toContain('let createRequestDispatched = false')
    expect(creator).toContain('finally {\n      setPassword(\'\')')
  })
})
