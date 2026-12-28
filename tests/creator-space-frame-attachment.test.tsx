// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import {
  CreatorSpaceLiquidStage,
  DiscussionAttachmentLightbox,
  DiscussionFrameAttachmentCard,
  driveFileIdFromUrl,
} from '@/components/creator-space-liquid-stage'
import {
  DISCUSSION_GALLERY_MAX_PHOTO_BYTES,
  DISCUSSION_GALLERY_MAX_VIDEO_BYTES,
  resolveDiscussionGalleryFile,
} from '@/components/creator-space-liquid-discussion'
import { driveThumbnailUrl, type CreatorSpaceSubmissionView, type DiscussionFrameAttachment } from '@/lib/creator-space-types'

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

  it('renders a bottom-left Google Drive link only when discussion is closed, and hides it when discussion is open', () => {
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
    expect(openLink).toBeNull()
  })

  it('normalizes mobile gallery files (including empty-MIME .mov) and enforces 10 MB photo / 100 MB video caps', () => {
    const emptyMimeMov = new File([new Uint8Array(32)], 'IMG_4021.MOV', { type: '' })
    const movRes = resolveDiscussionGalleryFile(emptyMimeMov)
    expect(movRes.ok).toBe(true)
    if (movRes.ok) {
      expect(movRes.kind).toBe('video')
      expect(movRes.normalizedFile.type).toBe('video/quicktime')
    }

    const emptyMimeWebp = new File([new Uint8Array(16)], 'screenshot.webp', { type: '' })
    const webpRes = resolveDiscussionGalleryFile(emptyMimeWebp)
    expect(webpRes.ok).toBe(true)
    if (webpRes.ok) {
      expect(webpRes.kind).toBe('photo')
      expect(webpRes.normalizedFile.type).toBe('image/webp')
    }

    const pdf = new File([new Uint8Array(16)], 'brief.pdf', { type: 'application/pdf' })
    expect(resolveDiscussionGalleryFile(pdf).ok).toBe(false)

    const hugePhoto = { name: 'big.jpg', type: 'image/jpeg', size: DISCUSSION_GALLERY_MAX_PHOTO_BYTES + 1 } as File
    expect(resolveDiscussionGalleryFile(hugePhoto)).toEqual({
      ok: false,
      error: 'Ukuran foto maksimal 10 MB.',
    })

    const hugeVideo = { name: 'big.mp4', type: 'video/mp4', size: DISCUSSION_GALLERY_MAX_VIDEO_BYTES + 1 } as File
    expect(resolveDiscussionGalleryFile(hugeVideo)).toEqual({
      ok: false,
      error: 'Ukuran video maksimal 100 MB.',
    })
  })

  it('renders gallery video & photo cards in tray, bubble, and natural-aspect lightbox', () => {
    const galleryVideo: DiscussionFrameAttachment = {
      format: 'creator-space-attachment-v1',
      revisionSequence: 2,
      mediaKind: 'video',
      mediaUrl: '/api/creator-space/review/sub-1/messages/msg-9/media',
      attachmentOrigin: 'gallery',
      strokes: [],
      texts: [],
    }

    const { container: bubbleContainer } = render(
      <DiscussionFrameAttachmentCard
        attachment={galleryVideo}
        size="bubble"
        onOpen={() => {}}
      />,
    )
    expect(
      bubbleContainer.querySelector('button[aria-label="Buka lampiran video V2"]'),
    ).toBeTruthy()
    expect(bubbleContainer.querySelector('video')?.getAttribute('src')).toBe(
      '/api/creator-space/review/sub-1/messages/msg-9/media',
    )
    expect(bubbleContainer.textContent).toContain('Video')

    const { container: trayContainer } = render(
      <DiscussionFrameAttachmentCard
        attachment={{
          format: 'creator-space-attachment-v1',
          revisionSequence: 2,
          mediaKind: 'photo',
          uploadedMediaKey: 'discussion/media/abcdefghijklmnopqrstu.jpg',
          attachmentOrigin: 'gallery',
          strokes: [],
          texts: [],
        }}
        previewOverrideUrl="blob:http://localhost:3000/local-preview"
        size="tray"
      />,
    )
    expect(trayContainer.querySelector('img')?.getAttribute('src')).toBe(
      'blob:http://localhost:3000/local-preview',
    )

    render(<DiscussionAttachmentLightbox attachment={galleryVideo} onClose={() => {}} />)
    const dialog = document.body.querySelector('[role="dialog"][aria-label="Lampiran Video · V2"]')
    expect(dialog).toBeTruthy()
    const lightboxVideo = dialog?.querySelector('video')
    expect(lightboxVideo?.hasAttribute('controls')).toBe(true)
  })
})
