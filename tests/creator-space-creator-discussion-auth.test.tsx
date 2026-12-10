// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { clearCurrentUserCache } from '@/hooks/use-current-user'
import { CreatorSpaceLiquidDiscussion } from '@/components/creator-space-liquid-discussion'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'

const routerReplace = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: routerReplace,
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}))

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  clearCurrentUserCache()
  routerReplace.mockReset()
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const submission: CreatorSpaceSubmissionView = {
  id: 'sub-creator-1',
  submissionCode: 'CR-010-0020',
  creatorProfileId: 'cp-1',
  creatorName: 'Deborah Lovine',
  creatorId: 'c-1',
  title: 'Odette Shirt',
  brand: 'Livou',
  completedOn: null,
  status: 'rejected',
  revision: 1,
  latestSequence: 1,
  driveUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view',
  linkedContentId: null,
  createdAt: '2026-12-10T01:00:00.000Z',
  updatedAt: '2026-12-10T02:00:00.000Z',
  paidAt: null,
  paidByName: null,
  followers: [],
}

const revision = {
  id: 'rev-1',
  sequence: 1,
  driveUrl: submission.driveUrl,
  submittedAt: '2026-12-10T01:00:00.000Z',
}

describe('Creator discussion drawer auth isolation', () => {
  it('never probes staff /api/auth/identity or redirects to /login when a creator opens Diskusi', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.includes('/api/auth/identity')) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
      }
      if (url.includes(`/api/creator-space/submissions/${submission.id}/messages/read`)) {
        return new Response(JSON.stringify({ advanced: false }), { status: 200 })
      }
      if (url.includes(`/api/creator-space/submissions/${submission.id}/messages`)) {
        return new Response(
          JSON.stringify({
            messages: [
              {
                id: 'msg-1',
                body: 'Mohon revisi bagian opening ya kak.',
                authorName: 'Elviana',
                authorKind: 'staff',
                createdAt: '2026-12-10T02:00:00.000Z',
                sourceRevisionId: 'rev-1',
                sequence: 1,
                ordinal: 1,
                reviewEventId: null,
                isOwn: false,
                replyTo: null,
                statusEvent: null,
                attachment: null,
              },
            ],
            nextCursor: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const { container, getByText } = render(
      <CreatorSpaceLiquidDiscussion
        mode="creator"
        submission={submission}
        detail={{ revisions: [revision], reviews: [] }}
        revision={revision}
        active={true}
        realtimeVersion={0}
        onClose={() => {}}
        onSubmissionMutated={() => {}}
      />,
    )

    await waitFor(() => {
      expect(getByText('Mohon revisi bagian opening ya kak.')).toBeTruthy()
    })

    const calledUrls = fetchMock.mock.calls.map(([arg]) =>
      typeof arg === 'string' ? arg : arg instanceof URL ? arg.toString() : arg.url,
    )
    expect(calledUrls.some((url) => url.includes('/api/auth/identity'))).toBe(false)
    expect(routerReplace).not.toHaveBeenCalled()

    // Creator can also open the `+` attachment & revision menu cleanly
    const plusButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Menu aksi dan lampiran diskusi"]',
    )
    expect(plusButton).toBeTruthy()
    fireEvent.click(plusButton!)
    expect(getByText('Galeri Foto & Video')).toBeTruthy()
    expect(getByText('Submit Hasil Revisi V2')).toBeTruthy()
  })
})
