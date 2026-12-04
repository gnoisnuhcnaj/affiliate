// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AgentConsentPanel, type AgentConsentView } from '@/components/agent-consent-panel'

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

    expect(screen.getByText('Persetujuan akses perangkat')).toBeTruthy()
    const approve = screen.getByRole('button', { name: 'Izinkan perangkat terpilih' }) as HTMLButtonElement
    expect(approve.disabled).toBe(false)
    fireEvent.click(approve)

    expect(screen.getByRole('alert').textContent).toBe('Pilih minimal satu perangkat untuk memberikan akses.')
    expect(approve.disabled).toBe(false)
    expect(onDecision).not.toHaveBeenCalled()
  })

  it('approves only selected workspace device IDs with the read-only scope visible and no duration pills', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={view} onDecision={onDecision} />)

    expect(screen.getByText('devices:read')).toBeTruthy()
    expect(screen.getByText('Hanya membaca status perangkat. Tidak dapat mengontrol HP.')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: '12 jam' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Test' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan perangkat terpilih' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledWith({ decision: 'approved', deviceIds: ['device-b'] }))
    expect(await screen.findByRole('status')).toBeTruthy()
  })

  it('allows selecting a single control device and passes expiresAt for the chosen duration pill', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    const now = Date.now()
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} onDecision={onDecision} />)

    expect(screen.getByText('Izinkan agent mengontrol satu HP pilihan. Akses dapat dicabut kapan saja.')).toBeTruthy()
    for (const label of ['1 jam', '8 jam', '12 jam', '24 jam']) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy()
    }
    // Single-device selection: checking second replaces first.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Office' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Test' }))
    fireEvent.click(screen.getByRole('tab', { name: '24 jam' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan perangkat terpilih' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    const decision = onDecision.mock.calls[0][0] as { decision: string; deviceIds: string[]; expiresAt?: string }
    expect(decision.decision).toBe('approved')
    expect(decision.deviceIds).toEqual(['device-b'])
    expect(decision.expiresAt).toBeTruthy()
    const deltaHours = (Date.parse(decision.expiresAt!) - now) / (60 * 60_000)
    expect(deltaHours).toBeGreaterThan(23.9)
    expect(deltaHours).toBeLessThan(24.1)
  })

  it('validates single-device control requirement and defaults duration to 12 jam for native control', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    const now = Date.now()
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} controlKind="native" onDecision={onDecision} />)

    expect(screen.getByText('Izinkan agent mengontrol satu HP pilihan. Akses dapat dicabut kapan saja.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan perangkat terpilih' }))
    expect(screen.getByRole('alert').textContent).toBe('Pilih tepat satu perangkat untuk memberikan akses kontrol.')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Android Office' }))
    fireEvent.click(screen.getByRole('button', { name: 'Izinkan perangkat terpilih' }))

    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    const decision = onDecision.mock.calls[0][0] as { decision: string; deviceIds: string[]; expiresAt?: string }
    expect(decision.deviceIds).toEqual(['device-a'])
    const deltaHours = (Date.parse(decision.expiresAt!) - now) / (60 * 60_000)
    expect(deltaHours).toBeGreaterThan(11.9)
    expect(deltaHours).toBeLessThan(12.1)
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
