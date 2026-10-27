// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CreatorSpaceSubmissionView, DiscussionMessage } from '@/lib/creator-space-types'
import { CreatorSpaceWorkspace, type DiscussionOpenRequest } from '@/components/creator-space-workspace'

vi.mock('@/hooks/use-current-user', () => ({ useCurrentUser: () => ({ user: { id: 'staff', role: 'admin', accountLevel: 'admin', pagePermissions: { '/creator-space': 'view' } }, loading: false }) }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'test-theme' } }))
const motionState = vi.hoisted(() => ({ reduced: false }))
vi.mock('motion/react', async importOriginal => ({ ...await importOriginal<typeof import('motion/react')>(), useReducedMotion: () => motionState.reduced }))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => null }))
vi.mock('@/components/drive-preview', () => ({ DrivePreview: () => <div data-testid="drive-preview" /> }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  motionState.reduced = false
})

const selected = (id: string): CreatorSpaceSubmissionView => ({
  id,
  submissionCode: 'FR-001-0001',
  creatorProfileId: 'creator-profile',
  creatorName: 'Creator',
  creatorId: 'creator',
  title: 'Sample submission',
  brand: 'Sample brand',
  completedOn: null,
  status: 'need_review',
  revision: 1,
  latestSequence: 1,
  driveUrl: 'https://drive.google.com/file/d/abcdefgh/view',
  linkedContentId: null,
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  paidAt: null,
  paidByName: null,
})

const revision = { id: 'revision-1', sequence: 1, driveUrl: 'https://drive.google.com/file/d/abcdefgh/view', submittedAt: '2026-10-25T00:00:00.000Z' }
const detail = { revisions: [revision], reviews: [] }
const quoteMessage: DiscussionMessage = {
  id: 'reply-message',
  body: 'A reply',
  authorName: 'Reply Author',
  authorKind: 'creator',
  createdAt: '2026-10-25T01:00:00.000Z',
  sourceRevisionId: revision.id,
  sequence: 1,
  ordinal: 2,
  reviewEventId: null,
  isOwn: false,
  replyTo: { id: 'older-target', body: 'Original body', authorName: 'Original Author' },
}
const olderTarget: DiscussionMessage = {
  ...quoteMessage,
  id: 'older-target',
  body: 'Original body',
  authorName: 'Original Author',
  ordinal: 1,
  replyTo: null,
}

function response(value: unknown): Response {
  return { ok: true, json: async () => value } as Response
}
function rect(top: number, height: number): DOMRect {
  return { x: 0, y: top, top, bottom: top + height, left: 0, right: 400, width: 400, height, toJSON: () => ({}) } as DOMRect
}

describe('Creator Space quote keyboard scrolling', () => {
  it.each([
    { label: 'keyboard activation', detail: 0, reduced: false, behavior: 'instant' },
    { label: 'pointer activation', detail: 1, reduced: false, behavior: 'smooth' },
    { label: 'reduced-motion pointer activation', detail: 1, reduced: true, behavior: 'instant' },
  ] as const)('keeps $label intent while loading an older target', async ({ detail: activationDetail, reduced, behavior }) => {
    motionState.reduced = reduced
    let resolveOlder!: (value: Response) => void
    const olderPage = new Promise<Response>((resolve) => { resolveOlder = resolve })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/submission-1')) return Promise.resolve(response(detail))
      if (url.includes('/messages?') && url.includes('cursor=older-1')) return olderPage
      if (url.includes('/messages?')) return Promise.resolve(response({ messages: [quoteMessage], nextCursor: 'older-1' }))
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
      unobserve() {}
    })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('[data-slot="scroll-area-viewport"]')) return rect(100, 600)
      if (this.dataset.messageId === olderTarget.id) return rect(700, 40)
      return rect(0, 0)
    })

    const row = selected('submission-1')
    const request: DiscussionOpenRequest = { submissionId: row.id, revisionId: revision.id, nonce: 1 }
    render(<CreatorSpaceWorkspace discussionRequest={request} selected={row} mode="creator" table={<span>Table fixture</span>} />)
    const quote = await screen.findByRole('button', { name: 'Lihat pesan asal dari Original Author' })
    const viewport = document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
    expect(viewport).not.toBeNull()
    const scrollTo = vi.fn()
    Object.defineProperty(viewport, 'scrollTo', { configurable: true, value: scrollTo })

    fireEvent.click(quote, { detail: activationDetail })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('cursor=older-1')))
    expect(scrollTo).not.toHaveBeenCalled()

    resolveOlder(response({ messages: [olderTarget], nextCursor: null }))
    await waitFor(() => expect(scrollTo).toHaveBeenCalled())
    expect(scrollTo.mock.calls.at(-1)?.[0]).toMatchObject({ behavior })
    expect(document.activeElement).toBe(document.querySelector(`[data-message-id="${olderTarget.id}"]`))
  })

  it.each([
    { label: 'keyboard activation', detail: 0, reduced: false, behavior: 'instant' },
    { label: 'pointer activation', detail: 1, reduced: false, behavior: 'smooth' },
    { label: 'reduced-motion pointer activation', detail: 1, reduced: true, behavior: 'instant' },
  ] as const)('uses the expected behavior for the new-message $label', async ({ detail: activationDetail, reduced, behavior }) => {
    motionState.reduced = reduced
    const newestMessage: DiscussionMessage = { ...quoteMessage, id: 'newest-message', body: 'New arrival', ordinal: 3, replyTo: null }
    let messageRefreshes = 0
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/submission-1')) return Promise.resolve(response(detail))
      if (url.includes('/messages?')) {
        messageRefreshes++
        return Promise.resolve(response({ messages: messageRefreshes === 1 ? [quoteMessage] : [quoteMessage, newestMessage], nextCursor: null }))
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
      unobserve() {}
    })

    const row = selected('submission-1')
    const request: DiscussionOpenRequest = { submissionId: row.id, revisionId: revision.id, nonce: 1 }
    const view = render(<CreatorSpaceWorkspace discussionRequest={request} selected={row} mode="creator" table={<span>Table fixture</span>} />)
    await screen.findByText('A reply')
    const viewport = document.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
    expect(viewport).not.toBeNull()
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 200 })
    Object.defineProperty(viewport, 'scrollTop', { configurable: true, writable: true, value: 0 })
    const scrollTo = vi.fn()
    Object.defineProperty(viewport, 'scrollTo', { configurable: true, value: scrollTo })

    view.rerender(<CreatorSpaceWorkspace discussionRequest={request} realtimeVersion={1} selected={row} mode="creator" table={<span>Table fixture</span>} />)
    const button = await screen.findByRole('button', { name: 'Pesan baru ↓' })
    fireEvent.click(button, { detail: activationDetail })

    expect(scrollTo).toHaveBeenCalledWith({ top: 1000, behavior })
  })
})
