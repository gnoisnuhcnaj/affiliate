import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const read = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')

describe('separate password reset dialogs', () => {
  it('mounts password controls only while the dedicated dialog is open', () => {
    const dialog = read('admin-password-reset-dialog.tsx')
    expect(dialog).toContain('target !== null')
    expect(dialog).toContain('{target && <AdminPasswordField')
    expect(dialog).toContain('if (!open && !saving)')
    expect(dialog).toContain('await onChanged(); onClose()')
  })
  it('keeps reset actions after Edit and enforces server-projected capabilities', () => {
    for (const file of ['team-panel.tsx', 'creator-portal-management-panel.tsx']) {
      const panel = read(file)
      expect(panel).toContain('accountManagement.canManage')
      expect(panel).toContain('auth?.canReset === true')
      expect(panel.indexOf('>Reset password</DropdownMenuItem>')).toBeGreaterThan(panel.indexOf('>Edit</DropdownMenuItem>'))
      expect(panel).toContain('<AdminPasswordResetDialog')
    }
    expect(read('team-member-dialog.tsx')).not.toContain('AdminPasswordField')
  })
})
