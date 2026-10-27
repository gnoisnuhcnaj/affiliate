import { describe, expect, it } from 'vitest'
import {
  DEV_MEMBER,
  requireAffiliateLinkAccess,
  type RoleGate,
} from '@/lib/api-auth-middleware'
import { canEditAffiliateLinks } from '@/lib/pages'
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

/**
 * The UI hides the affiliate fields with the same predicate the server gate
 * enforces. If they ever diverge, the form shows fields whose submit is then
 * refused — so this mirrors requireAffiliateLinkAccess case for case.
 */
describe('canEditAffiliateLinks (predikat bersama UI & server)', () => {
  it('admin boleh walau flag-nya mati', () => {
    expect(canEditAffiliateLinks({ role: 'admin', canManageAffiliateLinks: false })).toBe(true)
  })

  it('editor hanya boleh bila flag-nya hidup', () => {
    expect(canEditAffiliateLinks({ role: 'editor', canManageAffiliateLinks: true })).toBe(true)
    expect(canEditAffiliateLinks({ role: 'editor', canManageAffiliateLinks: false })).toBe(false)
  })

  it('viewer ditolak walau flag-nya hidup pada pemetaan legacy', () => {
    expect(canEditAffiliateLinks({ role: 'viewer', canManageAffiliateLinks: true })).toBe(false)
  })

  it('explicit page Edit plus flag permits any account role; page View does not', () => {
    expect(canEditAffiliateLinks({ role: 'viewer', pagePermissions: { '/brand-product': 'edit' }, canManageAffiliateLinks: true })).toBe(true)
    expect(canEditAffiliateLinks({ role: 'viewer', pagePermissions: { '/brand-product': 'view' }, canManageAffiliateLinks: true })).toBe(false)
    expect(canEditAffiliateLinks({ role: 'admin', pagePermissions: { '/brand-product': 'view' }, canManageAffiliateLinks: false })).toBe(false)
  })

  it('flag yang tidak ada dianggap tidak punya hak — jangan pernah jadi izin', () => {
    // Payload lama/parsial tidak boleh membuka field secara tidak sengaja.
    expect(canEditAffiliateLinks({ role: 'editor' })).toBe(false)
  })

  it('sepakat dengan gate server untuk setiap kombinasi yang diuji', () => {
    for (const role of ['admin', 'editor', 'viewer'] as const) {
      for (const flag of [true, false]) {
        const m = member(role, flag)
        expect(canEditAffiliateLinks(m)).toBe(verdict(requireAffiliateLinkAccess(ok(m))) === 'ok')
      }
    }
  })
})
