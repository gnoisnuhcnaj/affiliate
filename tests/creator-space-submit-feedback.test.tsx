// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS,
  CreatorSpaceConnectionBadge,
  CreatorSpaceSubmitFeedback,
} from '@/components/creator-space-submit-feedback'
import type { CreatorSpaceConnection } from '@/hooks/use-creator-space-events'

afterEach(() => cleanup())

const traceLines = () => document.querySelectorAll('[data-slot="trace"] > [data-slot="trace-line"]')

describe('Creator Space submit feedback', () => {
  it('keeps checking status to two non-expandable, honest server-request lines', () => {
    render(<CreatorSpaceSubmitFeedback status="checking" />)

    expect(traceLines()).toHaveLength(2)
    expect(screen.getByText('Memeriksa link dan akses media…')).toBeTruthy()
    expect(screen.getByText('Menunggu konfirmasi server…')).toBeTruthy()
    expect(document.querySelector('[data-slot="trace-collapsible"]')).toBeNull()
  })

  it('shows successful server confirmation and an optional summary', () => {
    render(<CreatorSpaceSubmitFeedback status="success" successSummary="Kiriman Creator A siap ditinjau." />)

    expect(traceLines()).toHaveLength(2)
    expect(screen.getByText('Kiriman berhasil disimpan')).toBeTruthy()
    expect(screen.getByText('Kiriman Creator A siap ditinjau.')).toBeTruthy()
    expect(CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS).toContain('bg-transparent')
  })

  it('shows the actual error and delegates retry to the parent', () => {
    const onRetry = vi.fn()
    render(<CreatorSpaceSubmitFeedback status="error" errorMessage="Akses file Google Drive ditolak." onRetry={onRetry} />)

    expect(traceLines()).toHaveLength(2)
    expect(screen.getByText('Akses file Google Drive ditolak.')).toBeTruthy()
    expect(screen.getByRole('alert').getAttribute('aria-live')).toBe('assertive')
    expect(document.querySelectorAll('[data-status="error"]')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('renders nothing for idle feedback and permits errors without retry', () => {
    const { container, rerender } = render(<CreatorSpaceSubmitFeedback status="idle" />)
    expect(container.innerHTML).toBe('')

    rerender(<CreatorSpaceSubmitFeedback status="error" />)
    expect(screen.getByText('Kiriman tidak dapat disimpan.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Coba lagi' })).toBeNull()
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
