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
  const allow = () => screen.getByRole('button', { name: /^Izinkan dan kembali ke / })
  const sent = (onDecision: ReturnType<typeof vi.fn>) =>
    onDecision.mock.calls[0][0] as { decision: string; deviceIds: string[]; allPhones?: true; expiresAt: string }
  const daysFromNow = (value: string) => (Date.parse(value) - Date.now()) / (24 * 60 * 60_000)

  it('has nothing to choose per phone, and gives access only after the button', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} controlKind="native" onDecision={onDecision} />)

    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByText('Semua, juga yang baru nanti')).toBeTruthy()
    expect(screen.getByText(/menekan tombol apa pun, termasuk tombol posting/)).toBeTruthy()
    expect(onDecision).not.toHaveBeenCalled()

    fireEvent.click(allow())
    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    expect(sent(onDecision)).toMatchObject({ decision: 'approved', deviceIds: ['device-a', 'device-b'], allPhones: true })
    expect(daysFromNow(sent(onDecision).expiresAt)).toBeCloseTo(30, 0)
    expect(await screen.findByRole('status')).toBeTruthy()
  })

  it('promises later phones only where they are really included', async () => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={view} onDecision={onDecision} />)
    expect(screen.getByText('Semua yang ada sekarang')).toBeTruthy()
    expect(screen.getByText(/hanya bisa melihat apakah HP tersambung/)).toBeTruthy()
    fireEvent.click(allow())
    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    expect(sent(onDecision)).not.toHaveProperty('allPhones')
  })

  it('says so when there is no phone yet', () => {
    const onDecision = vi.fn()
    render(<AgentConsentPanel view={{ ...view, devices: [] }} onDecision={onDecision} />)
    fireEvent.click(allow())
    expect(screen.getByRole('alert').textContent).toContain('Belum ada HP yang tersambung')
    expect(onDecision).not.toHaveBeenCalled()
  })

  it.each([
    ['24 jam', (value: string) => expect(daysFromNow(value)).toBeCloseTo(1, 0)],
    ['Tidak kedaluwarsa (sampai dicabut)', (value: string) => expect(value).toBe(AGENT_NEVER_EXPIRES_AT)],
  ])('offers all durations and sends %s', async (label, check) => {
    const onDecision = vi.fn().mockResolvedValue(undefined)
    render(<AgentConsentPanel view={{ ...view, scope: 'devices:control' }} onDecision={onDecision} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Berlaku selama' }))
    expect(screen.getAllByRole('option')).toHaveLength(6)
    fireEvent.click(screen.getByRole('option', { name: label }))
    fireEvent.click(allow())
    await waitFor(() => expect(onDecision).toHaveBeenCalledOnce())
    check(sent(onDecision).expiresAt)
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

    expect((await screen.findByRole('alert')).textContent).toContain('Keputusan belum tersimpan.')
    expect(screen.getByRole('button', { name: 'Tolak' })).toBeTruthy()
    expect(screen.queryByText('private detail')).toBeNull()
  })
})
