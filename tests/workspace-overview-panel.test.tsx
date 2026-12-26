// @vitest-environment happy-dom
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceOverview } from '@/components/workspace-overview'
import type { WorkspaceRow } from '@/lib/workspace-rows'

type Props = ComponentProps<typeof WorkspaceOverview>

const upload = {
  platform: 'tiktok', accountUsername: 'livou', accountArchived: false,
  uploadedAt: '2026-12-20', linkUpload: 'https://tiktok.com/1',
}
const row = (chips: WorkspaceRow['chips']) => ({
  contentId: 'c 1', accountUsername: 'livou', chips, tiktokCartStatus: null,
  products: [{ id: 'p', productName: 'Serum', brand: 'Livou', shopeeLink: '', tiktokLink: null }],
}) as unknown as WorkspaceRow
const posted = { platform: 'tiktok', state: 'completed', row: null, upload } as const
const waiting = { platform: 'shopee', state: 'waiting', row: null, upload: null } as const

const show = (props: Partial<Props>) => {
  const onOpenTab = vi.fn()
  render(<WorkspaceOverview row={row([waiting])} rowViews={[]} publication={null} onOpenTab={onOpenTab} {...props} />)
  return onOpenTab
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('WorkspaceOverview', () => {
  it('opens the tab where the work is done, and asks for no metrics before anything is out', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const onOpenTab = show({})
    fireEvent.click(screen.getByRole('button', { name: 'Jadwalkan Shopee' }))
    expect(onOpenTab).toHaveBeenCalledWith('auto-schedule')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('links a posted platform to its post and shows its numbers', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      platforms: [{ platform: 'tiktok', metrics: { views: 120 }, delta: { views: 20 }, measuredAt: '2026-12-21T00:00:00Z' }],
    }))
    vi.stubGlobal('fetch', fetchMock)
    show({ row: row([posted]) })
    expect(screen.getByRole('link', { name: /TikTok/ }).getAttribute('href')).toBe('https://tiktok.com/1')
    expect(screen.getByText('Semua sudah beres')).toBeTruthy()
    expect(await screen.findByText('120 views')).toBeTruthy()
    expect(screen.getByText('+20')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith('/api/uploaded/performance?contentId=c%201', expect.anything())
  })

  it('hides performance from a member without access to /uploaded', async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: 'Forbidden' }, { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    show({ row: row([posted]) })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByText('Performa')).toBeNull()
  })
})
