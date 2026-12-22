// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ScheduleTarget } from '@/components/auto-post-schedule-dialog'
import { Workspace } from '@/components/workspace'
import type { StageKind } from '@/lib/publication-stages'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/components/core/morphing-dialog', () => ({ useMorphingDialog: () => ({ isOpen: true, setIsOpen: vi.fn() }) }))
vi.mock('@/components/workspace-shell', () => ({ WorkspacePanes: ({ detail }: { detail: ReactNode }) => <>{detail}</> }))
vi.mock('@/components/workspace-content', () => ({ WorkspaceContent: () => null }))
vi.mock('@/components/workspace-list', () => ({ WorkspaceList: () => null }))
vi.mock('@/components/workspace-tabs', () => ({
  useWorkspaceTab: () => ['auto-schedule', vi.fn()],
  WorkspaceOverview: () => null,
  WorkspaceTabs: ({ autoSchedule }: { autoSchedule: () => ReactNode }) => <>{autoSchedule()}</>,
}))
vi.mock('@/components/content-edit-panel', () => ({ ContentEditPanel: () => null }))
vi.mock('@/components/auto-schedule-manual-dialog', () => ({ AutoScheduleManualDialog: () => null }))
vi.mock('@/components/tiktok-backfill-dialog', () => ({ TiktokBackfillDialog: () => null }))
vi.mock('@/components/tiktok-cart-dialog', () => ({ TikTokCartDialog: () => null }))
vi.mock('@/components/buffer-recovery-dialog', () => ({ BufferRecoveryDialog: () => null }))
vi.mock('@/components/auto-schedule-publication', () => ({
  AutoScheduleDraftFields: () => null,
  AutoSchedulePlatformRows: ({ onAutoPost }: { onAutoPost: (queueId: string, kind?: StageKind) => void }) => (
    <>
      <button onClick={() => onAutoPost('queue-account-a')}>Auto Post</button>
      <button onClick={() => onAutoPost('queue-account-a', 'comment')}>Auto Comment</button>
    </>
  ),
}))
vi.mock('@/components/auto-post-schedule-dialog', () => ({
  AutoPostScheduleDialog: ({ target }: { target: ScheduleTarget }) => <div role="dialog">{JSON.stringify(target)}</div>,
}))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Workspace Auto Post entry point', () => {
  it('opens the calendar with the clicked queue, stage kind, and current draft revision without a POST', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url)
      if (href.includes('/api/accounts/cross-post')) {
        return Response.json({ prefs: {} })
      }
      expect(href).toContain('/publications/content-a')
      return Response.json({ revision: 7, caption: 'Caption', commentBlocks: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<Workspace initialContentId="content-a" initialRows={[]} initialRowViews={[]} canEdit onClose={vi.fn()} />)
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/publications/content-a'))).toBe(true),
    )
    // Wait for the draft response to land before capturing its concurrency revision.
    await new Promise(resolve => setTimeout(resolve, 0))
    fireEvent.click(screen.getByRole('button', { name: 'Auto Post' }))
    expect(screen.getByRole('dialog').textContent).toBe('{"queueId":"queue-account-a","kind":"main","expectedRevision":7}')
    fireEvent.click(screen.getByRole('button', { name: 'Auto Comment' }))
    expect(screen.getByRole('dialog').textContent).toBe('{"queueId":"queue-account-a","kind":"comment","expectedRevision":7}')
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('/auto-post'))).toBe(true)
  })
})
