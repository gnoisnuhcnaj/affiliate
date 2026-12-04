import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Guard for the "Link affiliate" column in the Tim table.
 *
 * Three states, and each one exists for a reason:
 *  - agent  → dash: agents never log in, so the flag is meaningless for them.
 *  - admin  → "Selalu bisa": admins bypass the gate server-side. Rendering a
 *             switch would be a lie — it could show "off" while they can still
 *             edit affiliate links.
 *  - others → switch bound to the flag.
 */
const SOURCE = readFileSync(new URL('../components/team-panel.tsx', import.meta.url), 'utf8')

describe('kolom Link affiliate di halaman Tim', () => {
  it('agen tidak ditawari hak — mereka tidak pernah login', () => {
    expect(SOURCE).toMatch(/m\.type === 'agent' \? \(\s*<span className="text-muted-foreground">—<\/span>/)
  })

  it('admin ditampilkan "Selalu bisa", bukan switch yang bisa menyesatkan', () => {
    expect(SOURCE).toMatch(/m\.accountLevel === 'founder' \|\| \(m\.pagePermissions == null && m\.role === 'admin'\) \? \(/)
    expect(SOURCE).toMatch(/Selalu bisa/)
  })

  it('selain itu memakai Switch yang terikat pada flag', () => {
    expect(SOURCE).toMatch(/checked=\{Boolean\(m\.canManageAffiliateLinks\)\}/)
  })

  it('switch memberi label aksesibilitas yang menyebut nama anggotanya', () => {
    // Several switches share a page; a bare label would be ambiguous.
    expect(SOURCE).toMatch(/aria-label=\{`Hak link affiliate untuk \$\{m\.name\}`\}/)
  })

  it('hanya admin yang dapat mengubahnya', () => {
    expect(SOURCE).toMatch(/disabled=\{!isFounder\}/)
  })

  it('perubahan dikirim sebagai boolean ke PATCH', () => {
    expect(SOURCE).toMatch(/body: JSON\.stringify\(\{ canManageAffiliateLinks: next \}\)/)
  })

  it('Switch berasal dari komponen shadcn, bukan elemen mentah', () => {
    expect(SOURCE).toMatch(/import \{ Switch \} from '@\/components\/ui\/switch'/)
    expect(SOURCE).not.toMatch(/<input type="checkbox"/)
  })
})
