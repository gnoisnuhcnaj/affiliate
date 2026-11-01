// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AutoSchedulePlatformRows, type PublicationRowView } from '@/components/auto-schedule-publication'

vi.mock('next/image', () => ({ default: () => null }))
vi.mock('@/components/reui/stepper', () => ({
  Stepper: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StepperNav: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StepperItem: ({ children, loading }: { children: ReactNode; loading?: boolean }) => <div data-loading={loading}>{children}</div>,
  StepperTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  StepperIndicator: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  StepperTitle: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  StepperDescription: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  StepperSeparator: () => null,
}))

afterEach(cleanup)

describe('Scheduled publication status', () => {
  it('shows scheduled time and badge rather than an endless Uploading indicator', () => {
    const row: PublicationRowView = {
      id: 'queue', platform: 'threads', accountId: 'account', accountUsername: 'brand',
      stages: [{ id: 'stage', queueId: 'queue', kind: 'main', status: 'progress', method: 'auto', scheduledAt: '2099-11-03T12:30:00.000Z', resultUrl: null, resultAt: null, timePrecision: null, externalId: 'post', attemptToken: 'attempt', attemptNumber: 1, failureCode: null, failureMessage: null, cartConfirmed: null }],
      overall: { label: 'In progress', tone: 'working' },
      auto: { ready: false, supportedStages: 'main', reasonCode: 'in_progress', reason: 'Sedang dijadwalkan' },
    }
    const { container } = render(<AutoSchedulePlatformRows rows={[row]} contentId="content" busy={false} canEdit captionReady commentReady materialReady identityChosen onAutoPost={vi.fn()} onManual={vi.fn()} onManualSource={vi.fn()} onEditCart={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /threads.*Terjadwal/i }))
    expect(screen.getByText(/Terjadwal · .*19[.:]30.*WIB/)).toBeTruthy()
    expect(screen.queryByText('Uploading')).toBeNull()
    expect(container.querySelector('[data-loading="true"]')).toBeNull()
  })
})
