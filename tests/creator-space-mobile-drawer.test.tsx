// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CreatorSpaceSubmissionView } from '@/lib/creator-space-types'
import { CreatorSpaceWorkspace } from '@/components/creator-space-workspace'
vi.mock('@/hooks/use-current-user', () => ({ useCurrentUser: () => ({ user: { id: 'staff', role: 'admin', accountLevel: 'admin', pagePermissions: { '/creator-space': 'edit' } }, loading: false }) }))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }))
vi.mock('@/components/creator-space-theme.module.css', () => ({ default: { space: 'test-theme' } }))
vi.mock('@/components/drive-preview', () => ({ DrivePreview: () => <div data-testid="drive-preview" /> }))
vi.mock('@/components/creator-space-swipe-reply', () => ({ CreatorSpaceSwipeReply: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/core/border-trail', () => ({ BorderTrail: () => null }))
vi.mock('@/components/ui/drawer', () => ({
  Drawer: ({ children, open }: { children: React.ReactNode; open: boolean }) => open ? <>{children}</> : null,
  DrawerContent: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div>,
  DrawerHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
  DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DrawerClose: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
vi.mock('vaul', () => ({ Drawer: { Handle: () => <div /> } }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const row: CreatorSpaceSubmissionView = { id: 'demo', submissionCode: 'DEMO', creatorProfileId: 'demo', creatorName: 'Demo', creatorId: 'demo', title: 'Demo', brand: 'Demo', completedOn: null, status: 'need_review', revision: 1, latestSequence: 1, driveUrl: 'https://drive.google.com/file/d/DEMO_FILE_ID/view', linkedContentId: null, createdAt: '2026-10-25T03:00:00Z', updatedAt: '2026-10-25T03:00:00Z', paidAt: null, paidByName: null }
it('opens mobile drawer, keeps a single preview, and preserves draft through mini-preview switching', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/messages') ? { messages: [], nextCursor: null } : { revisions: [{ id: 'r1', sequence: 1, driveUrl: row.driveUrl, submittedAt: row.createdAt }], reviews: [] })))
  render(<CreatorSpaceWorkspace selected={row} mode="staff" table={<span>Table</span>} />)
  await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
  await waitFor(() => expect(screen.getByTestId('drive-preview')).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: 'Diskusi' }))
  const composer = await screen.findByRole('textbox', { name: 'Pesan diskusi · v1' })
  fireEvent.change(composer, { target: { value: 'Draft tetap ada' } })
  expect(screen.getAllByTestId('drive-preview')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Perbesar preview dan tutup diskusi' }))
  fireEvent.click(screen.getByRole('button', { name: 'Diskusi' }))
  expect((screen.getByRole('textbox', { name: 'Pesan diskusi · v1' }) as HTMLTextAreaElement).value).toBe('Draft tetap ada')
})
