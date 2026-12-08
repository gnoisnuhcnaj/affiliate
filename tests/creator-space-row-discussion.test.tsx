// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpacePortal } from '@/components/creator-space-portal'
import { CreatorSpaceReviewPanel } from '@/components/creator-space-review-panel'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }))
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
vi.mock('@/components/ui/dialog', () => ({ Dialog: () => null, DialogContent: () => null, DialogHeader: () => null, DialogTitle: () => null }))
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
})
