// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import {
  CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS,
  CreatorSpaceConnectionBadge,
  CreatorSpaceSubmitFeedback,
} from '@/components/creator-space-submit-feedback'
import type { CreatorSpaceConnection } from '@/hooks/use-creator-space-events'

afterEach(() => cleanup())

const statusContainer = () => screen.getByRole('status', { name: 'Status pengiriman' })

describe('Creator Space submit feedback', () => {
  it('shows one centered status line while checking', () => {
    render(<CreatorSpaceSubmitFeedback status="checking" />)

    const status = statusContainer()
    expect(status.textContent).toBe('Memeriksa dan mengirim kiriman…')
    expect(status.querySelector('[data-slot="spinner"]')).not.toBeNull()
    expect(status.querySelectorAll('p')).toHaveLength(1)
  })

  it('shows a single success line without removing the dialog surface', () => {
    render(<CreatorSpaceSubmitFeedback status="success" />)

    expect(statusContainer().textContent).toBe('Kiriman berhasil dikirim')
    expect(statusContainer().querySelector('svg.text-success')).not.toBeNull()
    expect(CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS).not.toContain('bg-transparent')
    expect(CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS).not.toContain('ring-0')
  })

  it('shows the actual error with a red X and uses assertive live feedback', () => {
    render(<CreatorSpaceSubmitFeedback status="error" errorMessage="Akses file Google Drive ditolak." />)

    const alert = screen.getByRole('alert', { name: 'Status pengiriman' })
    expect(alert.textContent).toBe('Akses file Google Drive ditolak.')
    expect(alert.getAttribute('aria-live')).toBe('assertive')
    expect(alert.querySelector('svg.text-destructive')).not.toBeNull()
    expect(alert.querySelectorAll('p')).toHaveLength(1)
  })

  it('renders nothing for idle feedback', () => {
    const { container } = render(<CreatorSpaceSubmitFeedback status="idle" />)
    expect(container.innerHTML).toBe('')
  })
})

describe('Creator Space connection badge', () => {
  it.each([
    ['live', 'Connected', 'bg-success/10'],
    ['fallback', 'Syncing', 'bg-info/10'],
    ['offline', 'Offline', 'bg-transparent'],
    ['denied', 'Akses berakhir', 'bg-transparent'],
    ['connecting', 'Menyambungkan…', 'bg-transparent'],
  ] as const satisfies readonly [CreatorSpaceConnection, string, string][])(
    'renders the %s connection state',
    (connection, label, classToken) => {
      render(<CreatorSpaceConnectionBadge connection={connection} />)
      const badge = screen.getByText(label).closest('[data-slot="badge"]')
      expect(badge?.className).toContain(classToken)
      expect(badge?.querySelector('[data-slot="spinner"]') !== null).toBe(connection === 'fallback')
    },
  )
})
