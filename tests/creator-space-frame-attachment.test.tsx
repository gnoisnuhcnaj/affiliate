// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import {
  CreatorSpaceLiquidStage,
  DiscussionAttachmentLightbox,
  DiscussionFrameAttachmentCard,
  driveFileIdFromUrl,
  driveThumbnailUrl,
} from '@/components/creator-space-liquid-stage'
import type { CreatorSpaceSubmissionView, DiscussionFrameAttachment } from '@/lib/creator-space-types'

afterEach(() => cleanup())

const FILE_ID = '1AbCdEfGhIjKlMnOpQrStUv'

function driveAttachment(overrides: Partial<DiscussionFrameAttachment> = {}): DiscussionFrameAttachment {
  return {
    format: 'creator-space-attachment-v1',
    revisionSequence: 1,
    timestampLabel: 'Frame',
    mediaKind: 'drive',
    sourceUrl: `https://drive.google.com/file/d/${FILE_ID}/view`,
    brand: 'Cassca',
    strokes: [{ id: 'st-1', color: '#ef4444', width: 2, points: [{ x: 10, y: 20 }, { x: 30, y: 40 }] }],
    texts: [],
    ...overrides,
  }
}

describe('Drive frame attachments', () => {
  it('extracts Drive file ids only from drive.google.com links', () => {
    expect(driveFileIdFromUrl(`https://drive.google.com/file/d/${FILE_ID}/view`)).toBe(FILE_ID)
    expect(driveFileIdFromUrl(`https://drive.google.com/thumbnail?id=${FILE_ID}&sz=w1000`)).toBe(FILE_ID)
    expect(driveFileIdFromUrl('https://drive.google.com/drive/folders/abc')).toBeNull()
    expect(driveFileIdFromUrl(`https://evil.example/file/d/${FILE_ID}/view`)).toBeNull()
    expect(driveFileIdFromUrl(undefined)).toBeNull()
  })

  it('renders the Drive thumbnail under strokes instead of an empty placeholder', () => {
    const { container } = render(<DiscussionFrameAttachmentCard attachment={driveAttachment()} />)
    const img = container.querySelector('img')
    expect(img?.getAttribute('src')).toBe(driveThumbnailUrl(FILE_ID))
    expect(container.querySelector('svg path')).toBeTruthy()
  })

  it('derives the thumbnail for attachments sent before mediaUrl was stored', () => {
    const { container } = render(
      <DiscussionFrameAttachmentCard attachment={driveAttachment({ mediaUrl: undefined })} />,
    )
    expect(container.querySelector('img')?.getAttribute('src')).toContain(`thumbnail?id=${FILE_ID}`)
  })

  it('prefers the stored snapshot route over the live Drive thumbnail', () => {
    const snapshotUrl = '/api/creator-space/review/sub-1/messages/msg-1/frame'
    const { container } = render(<DiscussionFrameAttachmentCard attachment={driveAttachment({ snapshotUrl })} />)
    expect(container.querySelector('img')?.getAttribute('src')).toContain(snapshotUrl)
  })

  it('portals the lightbox to document.body so transformed panels cannot trap it', () => {
    const { container } = render(
      <div style={{ transform: 'translate3d(0,0,0)' }}>
        <DiscussionAttachmentLightbox attachment={driveAttachment()} onClose={() => {}} />
      </div>,
    )
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy()
  })

  it('renders a bottom-left Google Drive link on the preview stage in both preview and discussion states', () => {
    const driveUrl = `https://drive.google.com/file/d/${FILE_ID}/view`
    const submission: CreatorSpaceSubmissionView = {
      id: 'sub-1',
      submissionCode: 'CR-010-0020',
      creatorProfileId: 'cp-1',
      creatorName: 'Deborah Lovine',
      brand: 'Livou',
      title: 'CR-010-0020',
      driveUrl,
      status: 'rejected',
      latestSequence: 1,
      revision: 1,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      completedOn: null,
      paidAt: null,
      paidByName: null,
      creatorId: 'c-1',
      linkedContentId: null,
      followers: [],
    }
    const revision = {
      id: 'rev-1',
      sequence: 1,
      driveUrl,
      submittedAt: '2026-12-10T00:00:00.000Z',
    }

    const { container, rerender } = render(
      <CreatorSpaceLiquidStage
        submission={submission}
        revisions={[revision]}
        activeRevision={revision}
        detailLoading={false}
        detailError=""
        onRetryDetail={() => {}}
        allowAnnotate={true}
        discussionOpen={false}
        unreadCount={0}
        onSelectRevision={() => {}}
        onOpenDiscussion={() => {}}
        onCloseStage={() => {}}
        onAttachFrameToChat={() => {}}
      />,
    )

    const closedLink = container.querySelector<HTMLAnchorElement>('a[aria-label="Buka di Google Drive"]')
    expect(closedLink?.getAttribute('href')).toBe(driveUrl)
    expect(closedLink?.getAttribute('target')).toBe('_blank')

    rerender(
      <CreatorSpaceLiquidStage
        submission={submission}
        revisions={[revision]}
        activeRevision={revision}
        detailLoading={false}
        detailError=""
        onRetryDetail={() => {}}
        allowAnnotate={true}
        discussionOpen={true}
        unreadCount={0}
        onSelectRevision={() => {}}
        onOpenDiscussion={() => {}}
        onCloseStage={() => {}}
        onAttachFrameToChat={() => {}}
      />,
    )

    const openLink = container.querySelector<HTMLAnchorElement>('a[aria-label="Buka di Google Drive"]')
    expect(openLink?.getAttribute('href')).toBe(driveUrl)
  })
})
