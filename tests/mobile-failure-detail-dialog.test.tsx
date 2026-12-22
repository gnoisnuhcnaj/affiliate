// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MobileFailureDetailDialog } from '@/components/mobile-failure-detail-dialog'
import { UploadFailureToast } from '@/components/mobile-upload-failure-notifications'
import { WorkspaceList } from '@/components/workspace-list'
import type { UploadFailureAlertItem } from '@/lib/mobile-upload-alert-types'
import type { StageRecord } from '@/lib/publication-stages'
import type { WorkspaceRow } from '@/lib/workspace-rows'

vi.mock('@/components/content-grid', () => ({
  ContentCardMedia: ({ photo }: { photo: { contentCode: string | null } }) => (
    <div data-testid="card-media">{photo.contentCode}</div>
  ),
}))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => null }))
vi.mock('@/components/use-business-now', () => ({ useBusinessNow: () => null }))

afterEach(() => {
  cleanup()
})

function makeStage(partial: Partial<StageRecord> = {}): StageRecord {
  return {
    id: 'stage-1',
    queueId: 'queue-1',
    kind: 'main',
    status: 'failed',
    method: 'auto',
    resultUrl: null,
    resultAt: null,
    timePrecision: null,
    externalId: null,
    attemptToken: null,
    attemptNumber: 1,
    failureCode: 'login_required',
    failureMessage: 'Aplikasi tiktok belum login untuk akun @sliceoflivou',
    cartConfirmed: null,
    providerId: 'mobile-mcp',
    failureScreenshotKey: 'agent/screenshots/shot-abc.png',
    updatedAt: '2026-12-05T03:00:00.000Z',
    deviceId: 'dev-a',
    deviceSlotNumber: 1,
    ...partial,
  }
}

function makeWorkspaceRow(contentId: string, contentCode: string, failedChip = false): WorkspaceRow {
  return {
    contentId,
    contentCode,
    picName: 'Admin',
    accountUsername: 'sliceoflivou',
    jenis: 'single_photo',
    previewFilename: 'cover.jpg',
    mediaFilenames: ['cover.jpg'],
    publishedUploads: [],
    backlog: false,
    rows: [],
    chips: [
      {
        platform: 'tiktok',
        state: failedChip ? 'failed' : 'completed',
        row: null,
        upload: null,
      },
    ],
    primaryProductName: 'Serum',
    primaryBrand: 'Livou',
    products: [],
    photo: {
      id: contentId,
      filename: 'cover.jpg',
      jenis: 'single_photo',
      judul: null,
      contentCode,
      creationMethod: null,
      creatorId: null,
      creatorName: null,
      tags: [],
      tagIds: [],
      tagDetails: [],
      videoFilename: null,
      slideFilenames: [],
      products: [],
      picName: 'Admin',
      uploadedAt: '',
    },
  }
}

describe('MobileFailureDetailDialog', () => {
  it('displays cause, code, HP slot, screenshot preview via authenticated route, and allows rescheduling on failed stages', () => {
    const onClose = vi.fn()
    const onReschedule = vi.fn()

    render(
      <MobileFailureDetailDialog
        target={{
          queueId: 'queue-1',
          contentCode: '051-S',
          platform: 'tiktok',
          accountUsername: 'sliceoflivou',
          deviceName: 'Samsung A55 Kantor',
          deviceSlotNumber: 1,
          stage: makeStage(),
        }}
        canEdit
        onClose={onClose}
        onReschedule={onReschedule}
      />,
    )

    expect(screen.getByText('Detail Kegagalan Unggah HP')).toBeTruthy()
    expect(screen.getByText(/Aplikasi tiktok belum login/)).toBeTruthy()
    expect(screen.getByText('Kode: login_required')).toBeTruthy()
    expect(screen.getByText(/Samsung A55 Kantor · Slot 1\/2/)).toBeTruthy()
    const img = screen.getByAltText('Screenshot layar HP saat kendala terjadi') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('/api/mobile-upload/screenshots/agent/screenshots/shot-abc.png')

    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan Ulang' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(onReschedule).toHaveBeenCalledWith('queue-1')
  })

  it('shows empty-screenshot fallback and hides Jadwalkan Ulang for uncertain (unknown) outcomes', () => {
    render(
      <MobileFailureDetailDialog
        target={{
          queueId: 'queue-2',
          contentCode: '052-R',
          platform: 'instagram',
          accountUsername: 'sliceoflivou',
          deviceName: 'HP B',
          deviceSlotNumber: 2,
          stage: makeStage({
            status: 'unknown',
            failureCode: 'publish_outcome_uncertain',
            failureMessage: 'Tombol terbitkan sudah ditekan tetapi koneksi terputus',
            failureScreenshotKey: null,
          }),
        }}
        canEdit
        onClose={vi.fn()}
        onReschedule={vi.fn()}
      />,
    )

    expect(screen.getByText('Status Unggahan HP Perlu Dicek')).toBeTruthy()
    expect(screen.getByText(/Screenshot layar HP tidak tersedia/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Jadwalkan Ulang' })).toBeNull()
  })
})

describe('WorkspaceList failed status filter', () => {
  it('shows Gagal (N) filter toggle and narrows displayed cards to failed Contents', () => {
    const rows = [
      makeWorkspaceRow('c-ok', '001-S', false),
      makeWorkspaceRow('c-fail', '002-S', true),
    ]

    render(
      <WorkspaceList
        rows={rows}
        selectedId="c-ok"
        onSelect={vi.fn()}
        issueContentIds={new Set(['c-fail'])}
      />,
    )

    expect(screen.getAllByTestId('card-media').map((el) => el.textContent)).toEqual(['001-S', '002-S'])
    fireEvent.click(screen.getByRole('button', { name: /Gagal \(1\)/ }))
    expect(screen.getAllByTestId('card-media').map((el) => el.textContent)).toEqual(['002-S'])
    fireEvent.click(screen.getByRole('button', { name: /Semua \(2\)/ }))
    expect(screen.getAllByTestId('card-media').map((el) => el.textContent)).toEqual(['001-S', '002-S'])
  })
})

describe('UploadFailureToast', () => {
  it('renders platform brand mark, failure screenshot thumbnail, and invokes onOpen / onClose', () => {
    const onOpen = vi.fn()
    const onClose = vi.fn()
    const item: UploadFailureAlertItem = {
      alertKey: 'stage-1:1:failed:2026-12-05T03:00:00.000Z',
      stageId: 'stage-1',
      queueId: 'queue-1',
      contentId: 'c-1',
      contentCode: '099-R',
      platform: 'instagram',
      accountUsername: 'sliceoflivou',
      status: 'failed',
      attemptNumber: 1,
      providerId: 'mobile-mcp',
      deviceName: 'HP Kantor A',
      deviceSlotNumber: 1,
      failureCode: 'login_required',
      failureMessage: 'Aplikasi instagram belum login untuk akun @sliceoflivou',
      failureScreenshotKey: 'agent/screenshots/toast-shot.png',
      failedAt: '2026-12-05T03:00:00.000Z',
    }

    render(<UploadFailureToast item={item} onOpen={onOpen} onClose={onClose} />)

    expect(screen.getByText('Gagal Upload')).toBeTruthy()
    expect(screen.getByText(/099-R · @sliceoflivou · HP Kantor A · Slot 1\/2/)).toBeTruthy()
    const thumb = screen.getByAltText('Screenshot layar HP terakhir') as HTMLImageElement
    expect(thumb.getAttribute('src')).toBe('/api/mobile-upload/screenshots/agent/screenshots/toast-shot.png')

    fireEvent.click(screen.getByRole('button', { name: 'Buka Konten' }))
    expect(onOpen).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
