import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

describe('invitation UI contract', () => {
  it('uses a single login field labelled Username atau Email and keeps the legacy wire key', () => {
    const staff = read('components/login-form.tsx')
    const creator = read('components/creator-login-form.tsx')
    expect(staff).toContain('Username atau Email')
    expect(staff).toContain('JSON.stringify({ username, password })')
    expect(creator).toContain('initialRealm="creator"')
    expect(creator).toContain('<LoginForm')
    expect(staff).toContain("'/api/creator-space/auth/login'")
  })

  it('requires distinct first and last names for invitation claims, without storing the secret in browser storage', () => {
    const form = read('components/invitation-join-form.tsx')
    const signup = read('components/motion/signup-form.tsx')
    expect(signup).toContain('Nama depan')
    expect(signup).toContain('Nama belakang')
    expect(signup).toContain('Gabungan nama maksimal 100 karakter.')
    expect(signup).toContain('values.email.trim().length > 320')
    expect(signup).toContain('!isValidAccountPassword(values.password)')
    expect(form).toContain("finally {\n      setValues(before => ({ ...before, password: '', confirmPassword: '' }))")
    expect(signup).not.toContain('I agree')
    expect(signup).not.toContain('values.terms')
    expect(form).toContain('username: data.username ?? current.username')
    expect(form).not.toMatch(/localStorage|sessionStorage/)
  })

  it('waits for a StrictMode in-flight exchange before reading cookie-bound status', () => {
    const form = read('components/invitation-join-form.tsx')
    expect(form).toContain('const pendingExchange = exchangeInFlight')
    expect(form).toContain('if (pendingExchange && !(await pendingExchange))')
    expect(form).toContain('if (active) await readStatus()')
  })

  it('does not show join date or login credential collection in Creator management', () => {
    const source = read('components/creator-portal-management-panel.tsx')
    expect(source).not.toContain('Tanggal Bergabung')
    expect(source).not.toContain('tanggal bergabung dikelola sistem')
    expect(source).toContain('<AdminPasswordResetDialog')
    expect(source).not.toContain('type="date"')
    expect(source).not.toContain('Password baru')
    expect(source).toContain('InvitationManagementPanel realm="creator"')
  })

  it('keeps owner password assignment inside edit dialogs and preserves row action composition', () => {
    const reset = read('components/admin-password-field.tsx')
    const staff = read('components/team-panel.tsx')
    const creator = read('components/creator-portal-management-panel.tsx')
    expect(reset).toContain('body: JSON.stringify({ password })')
    expect(reset).toContain('Simpan password')
    expect(staff).toContain('AccountRowActions')
    expect(creator).toContain('AccountRowActions')
  })

  it('completes invitation without email OTP and enables invitations independently of recovery SMTP', () => {
    const join = read('components/invitation-join-form.tsx')
    expect(join).not.toContain('invitation-code')
    expect(join).not.toContain('/invitations/verify')
    expect(join).not.toContain('/invitations/resend')
    expect(join).toContain('Akun sudah aktif')
    expect(join).toContain('Email belum diverifikasi')
    expect(read('components/team-panel.tsx')).toContain('accountManagement.invitationsEnabled === true')
    expect(read('components/creator-portal-management-panel.tsx')).toContain('accountManagement.invitationsEnabled === true')
  })

  it('uses only structured human names and one compact New invitation action', () => {
    for (const file of ['components/team-member-dialog.tsx', 'components/creator-portal-management-panel.tsx']) {
      const source = read(file)
      expect(source).not.toContain('Nama tersimpan')
      expect(source).not.toContain('structuredNames')
      expect(source).toContain('Nama depan')
      expect(source).toContain('Nama belakang')
    }
    const panel = read('components/invitation-management-panel.tsx')
    expect(panel).toContain("{creating ? 'Membuat…' : '+ New'}")
    expect(panel).not.toContain('Link privat berlaku 24 jam dan hanya ditampilkan saat dibuat.')
    expect(panel).not.toContain('<h3')
    expect(panel).toContain("fetch('/api/team/invitations'")
    expect(read('components/team-panel.tsx')).not.toContain('onClick={() => { setEditing(null); setDialogOpen(true) }}')
  })

  it('keeps join and recovery pages exact public paths and disables indexing', () => {
    const proxy = read('proxy.ts')
    const join = read('app/join/page.tsx')
    const recovery = read('app/recover/page.tsx')
    expect(proxy).toContain("path === '/join' || path === '/recover'")
    expect(join).toContain('robots: { index: false')
    expect(recovery).toContain('robots: { index: false')
  })
})
