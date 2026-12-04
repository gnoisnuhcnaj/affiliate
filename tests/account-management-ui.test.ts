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
  it('validates real-looking email and 6–256 character passwords', () => {
    expect(isValidAccountEmail('owner@example.com')).toBe(true)
    expect(isValidAccountEmail('owner@localhost')).toBe(false)
    expect(isValidAccountPassword('x'.repeat(5))).toBe(false)
    expect(isValidAccountPassword('x'.repeat(6))).toBe(true)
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
    const freelancer = source('creator-portal-management-panel.tsx')
    const teamPanel = source('team-panel.tsx')
    const reset = source('admin-password-field.tsx')
    expect(teamPanel).not.toContain('AuthMigrationDialog')
    expect(teamPanel).not.toContain('Login Auth')
    expect(team).not.toContain('emailOwnershipConfirmed')
    expect(team).not.toContain('/login`')
    expect(team).not.toContain("fetch(`/api/team/${member.id}/password`")
    expect(freelancer).toContain('expectedRevision: editing.revision')
    expect(freelancer).not.toContain('emailOwnershipConfirmed')
    expect(reset).toContain("method: 'POST'")
    expect(reset).toContain('body: JSON.stringify({ password })')
    expect(reset).toContain('type="password"')
    expect(teamPanel).toContain('m.auth?.canReset === true')
    expect(team).not.toContain('<AdminPasswordField')
    expect(freelancer).not.toContain('<AdminPasswordField')
    expect(freelancer).not.toContain('Username dan tanggal bergabung dikelola sistem')
    expect(teamPanel).toContain('>Reset password</DropdownMenuItem>')
    expect(freelancer).toContain('>Reset password</DropdownMenuItem>')
  })

  it('uses the ReUI overflow action composition without mounting dialogs inside the dropdown content', () => {
    const actions = source('account-row-actions.tsx')
    const reset = source('admin-password-field.tsx')
    expect(actions).toContain('<DropdownMenuTrigger asChild>')
    expect(actions).toContain('size="icon-sm" variant="ghost"')
    expect(actions).toContain('aria-label={`Aksi untuk ${name}`}')
    expect(actions).toContain('<MoreVertical aria-hidden="true" />')
    expect(source('team-panel.tsx')).toContain('<AccountRowActions name={m.name}>')
    expect(source('creator-portal-management-panel.tsx')).toContain('<AccountRowActions name={row.original.name}>')
    expect(reset).toContain('inFlight.current')
    expect(reset).toContain("setPassword('')")
    expect(reset).not.toContain('<Dialog')
  })

  it('keeps invitation uncertainty blocked and passwords ephemeral outside management forms', () => {
    const join = source('invitation-join-form.tsx')
    const team = source('team-member-dialog.tsx')
    const creator = source('creator-portal-management-panel.tsx')
    expect(join).toContain("setStatus({ state: 'uncertain'")
    expect(join).toContain('Jangan ulangi pendaftaran')
    expect(join).toContain("finally {\n      setValues(before => ({ ...before, password: '', confirmPassword: '' }))")
    expect(join).not.toMatch(/localStorage|sessionStorage/)
    expect(team).toContain("finally {\n      setPassword('')")
    expect(creator).not.toContain('type="password"')
    expect(creator).not.toContain('type="date"')
  })
})
