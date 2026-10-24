import { describe, expect, it, vi } from 'vitest'
import { copyInvitationLink } from '@/lib/copy-invitation-link'

describe('copy invitation on first click', () => {
  it('falls back when the first clipboard call is denied instead of requiring a second click', async () => {
    const select = vi.fn(), copySelected = vi.fn(() => true)
    const writeText = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
    expect(await copyInvitationLink('synthetic-link', { writeText, select, copySelected })).toBe(true)
    expect(select).toHaveBeenCalledOnce()
    expect(copySelected).toHaveBeenCalledOnce()
    expect(writeText).toHaveBeenCalledOnce()
  })
  it('supports missing clipboard and does not claim success when both methods fail', async () => {
    expect(await copyInvitationLink('synthetic-link', { select: () => {}, copySelected: () => false })).toBe(false)
  })
  it('does not run legacy copy when the modern clipboard succeeds', async () => {
    const copySelected = vi.fn(() => true)
    expect(await copyInvitationLink('synthetic-link', { writeText: async () => {}, select: () => {}, copySelected })).toBe(true)
    expect(copySelected).not.toHaveBeenCalled()
  })
})
