import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

describe('invitation UI contract', () => {
  it('uses a single login field labelled Username atau Email and keeps the legacy wire key', () => {
    const staff = read('components/login-form.tsx')
    const creator = read('components/freelancer-login-form.tsx')
    expect(staff).toContain('Username atau Email')
    expect(staff).toContain('JSON.stringify({ username, password })')
    expect(creator).toContain('Username atau Email')
    expect(creator).toContain('JSON.stringify({ username, password })')
  })

  it('requires distinct first and last names for invitation claims, without storing the secret in browser storage', () => {
    const form = read('components/invitation-join-form.tsx')
    expect(form).toContain('Nama depan')
    expect(form).toContain('Nama belakang')
    expect(form).toContain('invalidCombinedName || invalidEmail || invalidPassword')
    expect(form).toContain('combinedName.length > 100')
    expect(form).toContain('trimmedEmail.length > 320')
    expect(form).toContain('password.length < 12 || password.length > 256')
    expect(form).toContain('finally {\n      setPassword(\'\')')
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
    const source = read('components/freelancer-management-panel.tsx')
    expect(source).not.toContain('Tanggal Bergabung')
    expect(source).toContain('tanggal bergabung dikelola sistem')
    expect(source).not.toContain('type="date"')
    expect(source).not.toContain('Password baru')
    expect(source).toContain('InvitationManagementPanel realm="creator"')
  })

  it('replaces administrator plaintext reset with an empty recovery request and preserves row action composition', () => {
    const reset = read('components/account-password-reset-dialog.tsx')
    const staff = read('components/team-panel.tsx')
    const creator = read('components/freelancer-management-panel.tsx')
    expect(reset).toContain('body: JSON.stringify({})')
    expect(reset).toContain('Kirim pemulihan password')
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
    expect(read('components/freelancer-management-panel.tsx')).toContain('accountManagement.invitationsEnabled === true')
  })

  it('uses only structured human names and one compact New invitation action', () => {
    for (const file of ['components/team-member-dialog.tsx', 'components/freelancer-management-panel.tsx']) {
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
