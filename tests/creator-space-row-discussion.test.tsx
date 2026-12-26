// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpacePortal } from '@/components/creator-space-portal'
import { CreatorSpaceReviewPanel } from '@/components/creator-space-review-panel'

let mockIsMobile = false
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => mockIsMobile }))
vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: () => ({
    user: {
      id: 'staff-1',
      role: 'admin',
      accountLevel: 'user',
      pagePermissions: { '/creator-space': 'edit' },
    },
    loading: false,
  }),
}))
vi.mock('@/components/drive-preview', () => ({
  DrivePreview: ({ miniature }: { miniature?: boolean }) => (
    <div
      data-testid={miniature ? 'drive-preview-miniature' : 'drive-preview-full'}
    />
  ),
}))
vi.mock('@/hooks/use-discussion-target', () => ({ useDiscussionTarget: () => undefined }))
vi.mock('@/hooks/use-creator-space-events', () => ({ useCreatorSpaceEvents: () => ({ connection: 'live', update: 0 }) }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'creator-space-test-theme' } }))
vi.mock('./discussion-notifications', () => ({ DiscussionNotifications: () => null }))
vi.mock('@/components/creator-space-submit-feedback', () => ({
  CreatorSpaceConnectionBadge: () => null,
  CreatorSpaceSubmitFeedback: () => null,
  CREATOR_SPACE_SUBMIT_SUCCESS_DIALOG_CLASS: '',
}))
vi.mock('@/components/creator-space-history-timeline', () => ({ CreatorSpaceHistoryTimeline: () => null }))
vi.mock('@/components/ui/dialog', () => ({ Dialog: () => null, DialogContent: () => null, DialogFooter: () => null, DialogHeader: () => null, DialogTitle: () => null }))
vi.mock('@/components/ui/alert-dialog', () => ({ AlertDialog: () => null, AlertDialogContent: () => null, AlertDialogHeader: () => null, AlertDialogTitle: () => null, AlertDialogDescription: () => null, AlertDialogFooter: () => null, AlertDialogCancel: () => null }))
vi.mock('@/components/content-upload-sheet', () => ({ NewContentSheet: () => null }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const row: CreatorSpaceSubmissionView = {
  id: 'submission-unread',
  submissionCode: 'CR-001-0001',
  creatorProfileId: 'creator-profile',
  creatorName: 'Creator A',
  creatorId: 'creator-a',
  title: 'Sample submission',
  brand: 'Brand A',
  completedOn: null,
  status: 'need_review',
  revision: 2,
  latestSequence: 2,
  driveUrl: 'https://drive.google.com/file/d/abcdefgh/view',
  linkedContentId: null,
  createdAt: '2026-10-25T00:00:00.000Z',
  updatedAt: '2026-10-25T00:00:00.000Z',
  paidAt: null,
  paidByName: null,
  unreadDiscussionCount: 2,
  firstUnreadRevisionId: 'unread-revision',
  unreadDiscussionAuthors: [
    {
      kind: 'creator',
      id: 'creator-profile',
      name: 'Creator A',
      count: 2,
      firstUnreadRevisionId: 'unread-revision',
    },
  ],
}

function response(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function renderPanel(mode: 'creator' | 'staff', submission = row) {
  const messageRevisionCalls: string[] = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/creator-space/brands')) {
      return response({ brands: ['Brand A'] })
    }
    if (
      url.includes('/api/creator-space/submissions?offset=') ||
      url.includes('/api/creator-space/review?offset=')
    ) {
      return response({ submissions: [submission] })
    }
    if (url.includes(`/messages/read`)) {
      return response({ ok: true })
    }
    if (url.includes(`/messages`)) {
      const parsed = new URL(url, 'http://localhost')
      messageRevisionCalls.push(parsed.searchParams.get('revisionId') ?? '')
      return response({ messages: [], nextCursor: null })
    }
    if (
      url.endsWith(`/api/creator-space/submissions/${submission.id}`) ||
      url.endsWith(`/api/creator-space/review/${submission.id}`)
    ) {
      return response({
        submission,
        revisions: [
          {
            id: 'unread-revision',
            sequence: 1,
            driveUrl: submission.driveUrl,
            title: submission.title,
            brand: submission.brand,
            completedOn: null,
            createdAt: submission.createdAt,
          },
          {
            id: 'latest-revision',
            sequence: 2,
            driveUrl: submission.driveUrl,
            title: submission.title,
            brand: submission.brand,
            completedOn: null,
            createdAt: submission.createdAt,
            media: [
              {
                name: 'Video V2',
                kind: 'video',
                url: 'https://drive.google.com/file/d/abcdefgh/preview',
                sourceUrl: submission.driveUrl,
              },
            ],
          },
        ],
        reviews: [],
      })
    }
    if (url.includes('/api/creator-space/drive/validate')) {
      return response({ valid: true, kind: 'video' })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const panel =
    mode === 'creator' ? (
      <CreatorSpacePortal name="Creator A" />
    ) : (
      <CreatorSpaceReviewPanel canRegister={false} products={[]} members={[]} />
    )
  return { ...render(panel), messageRevisionCalls }
}

afterEach(() => {
  mockIsMobile = false
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Creator Space Liquid Glass row selection and unread discussion', () => {
  it.each(['creator', 'staff'] as const)(
    '%s pill row with unread chat opens Discussion on the first unread revision, including repeat clicks',
    async (mode) => {
      const { messageRevisionCalls } = renderPanel(mode)
      const pillRow = await screen.findByRole('row', {
        name: `Pilih konten ${row.submissionCode}`,
      })

      fireEvent.click(pillRow)
      expect(pillRow.getAttribute('aria-selected')).toBe('true')

      const discussionSection = screen.getByLabelText(
        `Panel diskusi ${row.submissionCode}`,
      )
      expect(discussionSection.parentElement?.getAttribute('aria-hidden')).toBe(
        'false',
      )
      await waitFor(() =>
        expect(messageRevisionCalls).toContain('unread-revision'),
      )

      const v2Buttons = await screen.findAllByRole('button', { name: 'V2' })
      fireEvent.click(v2Buttons[0])
      await waitFor(() =>
        expect(messageRevisionCalls).toContain('latest-revision'),
      )

      const countBeforeRepeat = messageRevisionCalls.filter(
        (rev) => rev === 'unread-revision',
      ).length
      fireEvent.click(pillRow)
      await waitFor(() =>
        expect(
          messageRevisionCalls.filter((rev) => rev === 'unread-revision')
            .length,
        ).toBeGreaterThan(countBeforeRepeat),
      )
    },
  )

  it.each(['creator', 'staff'] as const)(
    '%s row discuss icon explicitly opens Discussion even when unread count is zero',
    async (mode) => {
      const noUnread = {
        ...row,
        unreadDiscussionCount: 0,
        firstUnreadRevisionId: null,
        unreadDiscussionAuthors: [],
      }
      const { messageRevisionCalls } = renderPanel(mode, noUnread)
      const discussBtn = await screen.findByRole('button', {
        name: `Buka diskusi ${row.submissionCode}`,
      })

      fireEvent.click(discussBtn)
      const discussionSection = screen.getByLabelText(
        `Panel diskusi ${row.submissionCode}`,
      )
      expect(discussionSection.parentElement?.getAttribute('aria-hidden')).toBe(
        'false',
      )
      await waitFor(() =>
        expect(messageRevisionCalls).toContain('latest-revision'),
      )
    },
  )

  it.each(['creator', 'staff'] as const)(
    '%s pill row without unread chat only opens the 9:16 preview and hides annotation tools until Discussion opens',
    async (mode) => {
      const noUnread = {
        ...row,
        unreadDiscussionCount: 0,
        firstUnreadRevisionId: null,
        unreadDiscussionAuthors: [],
      }
      const { messageRevisionCalls } = renderPanel(mode, noUnread)
      const pillRow = await screen.findByRole('row', {
        name: `Pilih konten ${row.submissionCode}`,
      })

      fireEvent.click(pillRow)
      expect(pillRow.getAttribute('aria-selected')).toBe('true')
      expect(await screen.findByRole('button', { name: 'Tutup preview' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Coret di preview' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Tambah teks di preview' })).toBeNull()

      const discussionSection = screen.getByLabelText(
        `Panel diskusi ${row.submissionCode}`,
      )
      expect(discussionSection.parentElement?.getAttribute('aria-hidden')).toBe(
        'true',
      )
      expect(messageRevisionCalls).toHaveLength(0)
    },
  )

  it('renders clean white mobile discussion stage header above the sheet, keeps drawer top handle-only, and preserves draft across preview toggle', async () => {
    mockIsMobile = true
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
    renderPanel('staff')

    const openBtn = await screen.findByRole('button', {
      name: `Langsung buka diskusi ${row.submissionCode}`,
    })
    fireEvent.click(openBtn)

    // Back button, submission info, and version selector live in the white top stage header OUTSIDE the dialog sheet
    const backBtn = await screen.findByRole('button', {
      name: 'Kembali ke daftar konten',
    })
    const dialog = screen.getByRole('dialog', {
      name: `Diskusi ${row.submissionCode}`,
    })
    expect(dialog.parentElement?.parentElement).toBe(document.body)
    expect(dialog.contains(backBtn)).toBe(false)

    // Inside the white sheet dialog, there must be NO duplicate submission code or version button in the drawer header
    expect(dialog.textContent).not.toContain(row.submissionCode)
    const v2Btn = await screen.findByRole('button', { name: 'V2' })
    expect(dialog.contains(v2Btn)).toBe(false)

    // Docked 9:16 mini-player renders a lightweight Drive thumbnail <img> (never a heavy iframe or <video>)
    const miniPlayer = screen.getByRole('button', {
      name: 'Perbesar preview dan anotasi frame',
    })
    const miniThumb = miniPlayer.querySelector('img[data-drive-miniature="true"]')
    expect(miniThumb).not.toBeNull()
    expect(miniThumb?.getAttribute('src')).toContain('drive.google.com/thumbnail?id=abcdefgh')
    expect(miniPlayer.querySelector('iframe')).toBeNull()

    // Switch to latest V2 (with Drive-backed `media[0].sourceUrl`) so composer is active & verify lightweight thumbnail still renders (no iframe, no `<video src=".../preview">`)
    fireEvent.click(v2Btn)
    expect(
      miniPlayer.querySelector('img[data-drive-miniature="true"]'),
    ).not.toBeNull()
    expect(miniPlayer.querySelector('iframe')).toBeNull()
    expect(miniPlayer.querySelector('video')).toBeNull()
    const input = (await screen.findByRole('textbox', {
      name: 'Pesan diskusi · v2',
    })) as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Catatan revisi aman' } })

    fireEvent.click(miniPlayer)
    fireEvent.click(screen.getByRole('button', { name: 'Tutup preview' }))
    expect(
      (
        screen.getByRole('textbox', {
          name: 'Pesan diskusi · v2',
        }) as HTMLTextAreaElement
      ).value,
    ).toBe('Catatan revisi aman')

    // Tapping Back closes the mobile discussion stage cleanly
    fireEvent.click(backBtn)
    expect(
      screen.queryByRole('dialog', { name: `Diskusi ${row.submissionCode}` }),
    ).toBeNull()
  })

  it('does not trigger redundant list/detail/messages reload storms when opening an already-read discussion', async () => {
    const alreadyRead: CreatorSpaceSubmissionView = {
      ...row,
      unreadDiscussionCount: 0,
      firstUnreadRevisionId: null,
      unreadDiscussionAuthors: [],
    }
    const calls: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('/api/creator-space/review?offset=')) {
        return response({ submissions: [alreadyRead] })
      }
      if (url.includes('/messages/read')) {
        return response({ advanced: false })
      }
      if (url.includes('/messages')) {
        return response({
          messages: [
            {
              id: 'msg-1',
              ordinal: 1,
              sequence: 2,
              authorKind: 'creator',
              authorName: 'Creator A',
              body: 'Halo tim',
              createdAt: '2026-10-25T01:00:00.000Z',
              isOwn: false,
              replyTo: null,
            },
          ],
          nextCursor: null,
        })
      }
      if (url.endsWith(`/api/creator-space/review/${alreadyRead.id}`)) {
        return response({
          submission: alreadyRead,
          revisions: [
            {
              id: 'latest-revision',
              sequence: 2,
              driveUrl: alreadyRead.driveUrl,
              title: alreadyRead.title,
              brand: alreadyRead.brand,
              completedOn: null,
              createdAt: alreadyRead.createdAt,
            },
          ],
          reviews: [],
        })
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<CreatorSpaceReviewPanel canRegister={false} products={[]} members={[]} />)

    const discussBtn = await screen.findByRole('button', {
      name: `Buka diskusi ${alreadyRead.submissionCode}`,
    })
    calls.length = 0
    fireEvent.click(discussBtn)

    await screen.findByText('Halo tim')
    await new Promise((r) => setTimeout(r, 380))

    const detailCalls = calls.filter((u) => u.endsWith(`/api/creator-space/review/${alreadyRead.id}`))
    const messageCalls = calls.filter((u) => u.includes('/messages?'))
    const listReloadCalls = calls.filter((u) => u.includes('/api/creator-space/review?offset='))
    expect(detailCalls).toHaveLength(1)
    expect(messageCalls).toHaveLength(1)
    expect(listReloadCalls).toHaveLength(0)
  })

  it('caps initial mobile card DOM batch to 40 items and caches submission detail across card switches', async () => {
    mockIsMobile = true
    const manyRows: CreatorSpaceSubmissionView[] = Array.from(
      { length: 95 },
      (_, idx) => ({
        ...row,
        id: `sub-${idx + 1}`,
        submissionCode: `CR-001-${String(idx + 1).padStart(4, '0')}`,
        createdAt: `2026-10-${String((idx % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
        unreadDiscussionCount: 0,
        firstUnreadRevisionId: null,
        unreadDiscussionAuthors: [],
      }),
    )

    let detailFetchesForFirst = 0
    const firstSorted = [...manyRows].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt) ||
      b.submissionCode.localeCompare(a.submissionCode, 'id', { numeric: true }),
    )[0]
    const secondSorted = [...manyRows].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt) ||
      b.submissionCode.localeCompare(a.submissionCode, 'id', { numeric: true }),
    )[1]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/api/creator-space/review?offset=')) {
          return response({ submissions: manyRows })
        }
        if (url.endsWith(`/api/creator-space/review/${firstSorted.id}`)) {
          detailFetchesForFirst += 1
        }
        const matchId = /\/api\/creator-space\/review\/([^/?]+)$/.exec(url)?.[1]
        if (matchId) {
          return response({
            revisions: [
              {
                id: `${matchId}-r1`,
                sequence: 1,
                driveUrl: row.driveUrl,
                submittedAt: row.createdAt,
              },
            ],
            reviews: [],
          })
        }
        return response({ messages: [], nextCursor: null })
      }),
    )

    const { container } = render(
      <CreatorSpaceReviewPanel canRegister={false} products={[]} members={[]} />,
    )

    await screen.findByText(firstSorted.submissionCode)
    const renderedCards = container.querySelectorAll('div[aria-expanded]')
    expect(renderedCards.length).toBe(40)

    // Expand first card -> fetches detail once & uses lightweight <img> thumbnail (never iframe)
    fireEvent.click(renderedCards[0])
    await waitFor(() => expect(detailFetchesForFirst).toBe(1))
    expect(
      renderedCards[0].querySelector('img[data-drive-miniature="true"]'),
    ).not.toBeNull()
    expect(renderedCards[0].querySelector('iframe')).toBeNull()

    // Switch to second card, then switch back to first card -> served from in-memory cache (0 extra fetches)
    fireEvent.click(renderedCards[1])
    await screen.findByLabelText(`Perbesar preview ${secondSorted.submissionCode}`)
    fireEvent.click(renderedCards[0])
    await screen.findByLabelText(`Perbesar preview ${firstSorted.submissionCode}`)
    expect(detailFetchesForFirst).toBe(1)
  })
})
