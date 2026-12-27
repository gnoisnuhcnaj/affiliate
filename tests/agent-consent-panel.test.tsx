// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AgentConsentPanel, type AgentConsentView } from '@/components/agent-consent-panel'
import { AGENT_NEVER_EXPIRES_AT } from '@/lib/agent-auth/durations'

// happy-dom cancels native Web Animations with rejected promises on cleanup.
vi.mock('motion/react', async (original) => {
  const React = await import('react')
  const actual = await original<typeof import('motion/react')>()
  const cache = new Map<string, React.ForwardRefExoticComponent<Record<string, unknown> & React.RefAttributes<unknown>>>()
  const motion = new Proxy({}, { get: (_target, tag: string) => {
    if (!cache.has(tag)) cache.set(tag, React.forwardRef(function MotionTestElement(props: Record<string, unknown>, ref) {
      const clean = Object.fromEntries(Object.entries(props).filter(([key]) => !['initial', 'animate', 'exit', 'transition', 'layout', 'layoutRoot', 'layoutId', 'layoutScroll', 'variants', 'custom', 'whileHover', 'whileTap', 'onAnimationComplete'].includes(key)))
      return React.createElement(tag, { ...clean, ref })
    }))
    return cache.get(tag)
  } })
  return { ...actual, motion, AnimatePresence: ({ children }: { children: React.ReactNode }) => children, useReducedMotion: () => true }
})

afterEach(cleanup)

const view: AgentConsentView = {
  clientName: 'Workspace Reader',
  workspaceName: 'Workspace North',
  scope: 'devices:read',
  devices: [
    { id: 'device-a', name: 'Android Office' },
    { id: 'device-b', name: 'Android Test' },
  ],
  expiresAt: '2026-11-17T12:00:00.000Z',
}

describe('AgentConsentPanel', () => {
  it('requires a device before approval without disabling the submit button', () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={view} onDecision={onDecision} />)

    expect(screen.getByText('Izinkan Workspace Reader melihat status HP Anda?')).toBeTruthy()
    const approve = screen.getByRole('button', { name: 'Izinkan' }) as HTMLButtonElement
    expect(approve.disabled).toBe(false)
    fireEvent.click(approve)

    expect(screen.getByRole('alert').textContent).toBe('Pilih minimal satu HP.')
    expect(approve.disabled).toBe(false)
    expect(onDecision).not.toHaveBeenCalled()
  })

  it('has the only phone ready, but gives access only after Izinkan', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control', devices: [view.devices[0]] }} onDecision={onDecision} />)
    expect(onDecision).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))
    await waitFor(() => expect(onDecision).toHaveBeenCalledWith(expect.objectContaining({ decision: 'approved', deviceIds: ['device-a'] })))
  })

  it('approves only selected workspace device IDs with read-only scope and default 30 hari duration', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    const now = Date.now()
    render(<AgentConsentPanel view={view} onDecision={onDecision} />)

    expect(screen.getByText('Melihat layar atau menggerakkan HP')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Berlaku selama' }).textContent).toContain('30 hari')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    const decision = onDecision.mock.calls[0][0] as { decision: string; deviceIds: string[]; expiresAt?: string }
    expect(decision.decision).toBe('approved')
    expect(decision.deviceIds).toEqual(['device-b'])
    const deltaDays = (Date.parse(decision.expiresAt!) - now) / (24 * 60 * 60_000)
    expect(deltaDays).toBeGreaterThan(29.9)
    expect(deltaDays).toBeLessThan(30.1)
    expect(await screen.findByRole('status')).toBeTruthy()
  })

  it('lists all 6 OAuth session durations and passes 24 jam or never-expiring sentinel on approval', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    const now = Date.now()
    const { unmount } = render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} onDecision={onDecision} />)

    expect(screen.getByText('Membuka aplikasi, mengetik, dan menekan tombol apa pun, termasuk tombol posting')).toBeTruthy()
    fireEvent.click(screen.getByRole('combobox', { name: 'Berlaku selama' }))
    for (const label of [
      '24 jam',
      '1 minggu',
      '2 minggu',
      '30 hari',
      '90 hari',
      'Tidak kedaluwarsa (sampai dicabut)',
    ]) {
      expect(screen.getByRole('option', { name: label })).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('option', { name: '24 jam' }))

    // Multi-device selection: checking second keeps first checked.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Office' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    const bounded = onDecision.mock.calls[0][0] as { decision: string; deviceIds: string[]; expiresAt?: string }
    expect(bounded.decision).toBe('approved')
    expect(bounded.deviceIds).toEqual(['device-a', 'device-b'])
    const deltaHours = (Date.parse(bounded.expiresAt!) - now) / (60 * 60_000)
    expect(deltaHours).toBeGreaterThan(23.9)
    expect(deltaHours).toBeLessThan(24.1)

    unmount()
    const onNever = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} controlKind="native" onDecision={onNever} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Berlaku selama' }))
    fireEvent.click(screen.getByRole('option', { name: 'Tidak kedaluwarsa (sampai dicabut)' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Office' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))

    await waitFor(() => expect(onNever).toHaveBeenCalledWith({
      decision: 'approved',
      deviceIds: ['device-a'],
      expiresAt: AGENT_NEVER_EXPIRES_AT,
    }))
  })

  it('validates multi-device control requirement, supports Select All, and defaults duration to 30 hari for native control', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    const now = Date.now()
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} controlKind="native" onDecision={onDecision} />)

    expect(screen.getByText('Membuka aplikasi, mengetik, dan menekan tombol apa pun, termasuk tombol posting')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))
    expect(screen.getByRole('alert').textContent).toBe('Pilih minimal satu HP.')
    fireEvent.click(screen.getByRole('button', { name: 'Pilih semua' }))
    expect(screen.getByRole('button', { name: 'Hapus semua' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    const decision = onDecision.mock.calls[0][0] as { decision: string; deviceIds: string[]; expiresAt?: string }
    expect(decision.deviceIds).toEqual(['device-a', 'device-b'])
    const deltaDays = (Date.parse(decision.expiresAt!) - now) / (24 * 60 * 60_000)
    expect(deltaDays).toBeGreaterThan(29.9)
    expect(deltaDays).toBeLessThan(30.1)
  })

  it('sends a denial without device IDs and shows no token or authorization URL', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    const { container } = render(<AgentConsentPanel view={view} onDecision={onDecision} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tolak' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledWith({ decision: 'denied' }))
    expect(container.textContent).not.toContain('access_token')
    expect(container.textContent).not.toContain('authorization code')
    expect(container.querySelector('a[href]')).toBeNull()
  })

  it('keeps the choice available after the decision callback fails', async () => {
    const onDecision = vi.fn().mockRejectedValueOnce(new Error('private detail'))
    render(<AgentConsentPanel view={view} onDecision={onDecision} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tolak' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Keputusan belum tersimpan. Coba lagi atau batalkan permintaan.')
    expect(screen.getByRole('button', { name: 'Tolak' })).toBeTruthy()
    expect(screen.queryByText('private detail')).toBeNull()
  })
})
