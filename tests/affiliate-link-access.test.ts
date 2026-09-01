import { describe, expect, it } from 'vitest'
import {
  DEV_MEMBER,
  requireAffiliateLinkAccess,
  type RoleGate,
} from '@/lib/api-auth-middleware'
import type { TeamMemberView } from '@/lib/api-team'
import type { StaffRole } from '@/db/schema'

function member(role: StaffRole, canManageAffiliateLinks: boolean): TeamMemberView {
  return {
    id: 'm1',
    name: 'Uji',
    type: 'human',
    status: 'active',
    notes: null,
    createdAt: '2026-09-01T00:00:00.000Z',
    username: 'uji',
    role,
    allowedPages: null,
    canManageAffiliateLinks,
  }
}

const ok = (m: TeamMemberView): RoleGate => ({ ok: true, member: m, role: m.role })
const denied: RoleGate = { ok: false, response: { status: 403 } as never }

function verdict(gate: RoleGate): string {
  if (!gate.ok) return String((gate.response as { status?: number }).status)
  return 'ok'
}

describe('requireAffiliateLinkAccess', () => {
  it('admin selalu boleh — ia yang memberi hak, jadi tidak boleh terkunci', () => {
    expect(verdict(requireAffiliateLinkAccess(ok(member('admin', false))))).toBe('ok')
  })

  it('editor TANPA flag ditolak 403', () => {
    expect(verdict(requireAffiliateLinkAccess(ok(member('editor', false))))).toBe('403')
  })

  it('editor DENGAN flag diizinkan', () => {
    expect(verdict(requireAffiliateLinkAccess(ok(member('editor', true))))).toBe('ok')
  })

  it('viewer DENGAN flag pun ditolak — peran tetap berlaku lebih dulu', () => {
    // requireRole('editor') sudah menolak viewer sebelum gate ini dipanggil,
    // tetapi gate ini tidak boleh membuka pintu bagi siapa pun di bawah editor.
    expect(verdict(requireAffiliateLinkAccess(ok(member('viewer', true))))).toBe('403')
  })

  it('meneruskan penolakan dari requireRole tanpa mengubahnya', () => {
    const gate = requireAffiliateLinkAccess(denied)
    expect(gate.ok).toBe(false)
    expect(verdict(gate)).toBe('403')
  })

  it('mode dev (fail-open) tetap diizinkan agar alur lokal tidak terblokir', () => {
    expect(verdict(requireAffiliateLinkAccess({ ok: true, member: DEV_MEMBER, role: 'admin' }))).toBe('ok')
  })

  it('flag dimatikan belakangan langsung berlaku — dibaca per permintaan', () => {
    // Role/flag tidak pernah tersimpan di token, jadi perubahan langsung efektif.
    const before = member('editor', true)
    const after = member('editor', false)
    expect(verdict(requireAffiliateLinkAccess(ok(before)))).toBe('ok')
    expect(verdict(requireAffiliateLinkAccess(ok(after)))).toBe('403')
  })
})
