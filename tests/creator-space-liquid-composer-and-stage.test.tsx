// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpaceLiquidStage } from '@/components/creator-space-liquid-stage'
import { CreatorSpaceLiquidDiscussion } from '@/components/creator-space-liquid-discussion'

const mockUser = vi.hoisted(() => ({
  user: {
    id: 'staff-1',
    name: 'Staff Reviewer',
    role: 'admin',
    accountLevel: 'admin',
    pagePermissions: { '/creator-space': 'edit' },
  },
  loading: false,
}))

vi.mock('@/hooks/use-current-user', () => ({
  useCurrentUser: () => mockUser,
}))

vi.mock('@/components/drive-preview', () => ({
  DrivePreview: () => <div data-testid="drive-preview" />,
}))

vi.mock('@/components/creator-space-swipe-reply', () => ({
  CreatorSpaceSwipeReply: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}))

function makeSubmission(
  overrides: Partial<CreatorSpaceSubmissionView> = {},
): CreatorSpaceSubmissionView {
  return {
    id: 'sub-17',
    submissionCode: 'CR-010-0017',
    creatorProfileId: 'cp-1',
    creatorName: 'Deborah Lovine',
    creatorId: 'cr-1',
    title: 'CR-010-0017',
    brand: 'Livou',
    completedOn: null,
    status: 'need_review',
    revision: 1,
    latestSequence: 1,
    driveUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view',
    linkedContentId: null,
    createdAt: '2026-12-09T03:00:00Z',
    updatedAt: '2026-12-09T03:00:00Z',
    paidAt: null,
    paidByName: null,
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CreatorSpaceLiquidStage mobile-full top version pill', () => {
  it('places V1 in the top bar beside the submission code and keeps only Drive + Diskusi in the bottom bar', () => {
    const submission = makeSubmission()
    const revisions = [
      {
        id: 'rev-1',
        sequence: 1,
        driveUrl: submission.driveUrl,
        submittedAt: submission.createdAt,
      },
    ]

    const { container } = render(
      <CreatorSpaceLiquidStage
        submission={submission}
        revisions={revisions}
        activeRevision={revisions[0]}
        detailLoading={false}
        detailError=""
        onRetryDetail={() => {}}
        allowAnnotate={false}
        discussionOpen={false}
        unreadCount={0}
        variant="mobile-full"
        onSelectRevision={() => {}}
        onOpenDiscussion={() => {}}
        onCloseStage={() => {}}
        onAttachFrameToChat={() => {}}
      />,
    )

    const controlBars = container.querySelectorAll('[data-player-control]')
    const topBar = controlBars[0]!
    const bottomBar = controlBars[controlBars.length - 1]!

    expect(topBar.textContent).toContain('CR-010-0017')
    expect(topBar.textContent).toContain('V1')
    expect(bottomBar.textContent).toContain('Drive')
    expect(bottomBar.textContent).toContain('Diskusi')
    expect(bottomBar.textContent).not.toContain('V1')
  })
})

describe('CreatorSpaceLiquidDiscussion simple + popup menu and dynamic V2 actions', () => {
  const stubGlobals = () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ messages: [], nextCursor: null }),
      ),
    )
  }

  it('shows Galeri Foto & Video, Approve, and Ajukan Revisi V2 inside the + popup for Staff when status is Review', () => {
    stubGlobals()
    const submission = makeSubmission({ status: 'need_review', latestSequence: 1 })
    const revision = {
      id: 'rev-1',
      sequence: 1,
      driveUrl: submission.driveUrl,
      submittedAt: submission.createdAt,
    }

    render(
      <CreatorSpaceLiquidDiscussion
        mode="staff"
        submission={submission}
        detail={{ revisions: [revision], reviews: [] }}
        revision={revision}
        active={true}
        mobile={true}
        realtimeVersion={1}
        onClose={() => {}}
        onSubmissionMutated={() => {}}
      />,
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Menu aksi dan lampiran diskusi' }),
    )

    const menu = screen.getByRole('menu', {
      name: 'Menu aksi dan lampiran diskusi',
    })
    expect(menu.textContent).toContain('Galeri Foto & Video')
    expect(menu.textContent).toContain('Approve')
    expect(menu.textContent).toContain('Ajukan Revisi V2')
    expect(menu.textContent).not.toContain('Template Cepat')

    fireEvent.click(screen.getByRole('menuitem', { name: 'Ajukan Revisi V2' }))
    expect(
      screen.getByRole('button', { name: 'Batalkan mode Ajukan Revisi V2' }),
    ).toBeTruthy()
    expect(
      screen.getByPlaceholderText('Tulis catatan revisi V2...'),
    ).toBeTruthy()
  })

  it('shows Galeri Foto & Video and Submit Hasil Revisi V2 inside the + popup for Creator when status is Revisi', () => {
    stubGlobals()
    const submission = makeSubmission({ status: 'rejected', latestSequence: 1 })
    const revision = {
      id: 'rev-1',
      sequence: 1,
      driveUrl: submission.driveUrl,
      submittedAt: submission.createdAt,
    }

    render(
      <CreatorSpaceLiquidDiscussion
        mode="creator"
        submission={submission}
        detail={{ revisions: [revision], reviews: [] }}
        revision={revision}
        active={true}
        mobile={true}
        realtimeVersion={1}
        onClose={() => {}}
        onSubmissionMutated={() => {}}
      />,
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Menu aksi dan lampiran diskusi' }),
    )

    const menu = screen.getByRole('menu', {
      name: 'Menu aksi dan lampiran diskusi',
    })
    expect(menu.textContent).toContain('Galeri Foto & Video')
    expect(menu.textContent).toContain('Submit Hasil Revisi V2')
    expect(menu.textContent).not.toContain('Ajukan Revisi')
    expect(menu.textContent).not.toContain('Template Cepat')

    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Submit Hasil Revisi V2' }),
    )
    expect(screen.getByText('Submit Hasil Revisi V2')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Submit Hasil Revisi V2' }),
    ).toBeTruthy()
  })
})
