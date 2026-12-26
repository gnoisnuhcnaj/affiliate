// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { UploadedData } from '@/components/uploaded-form-dialog'
import { UploadedPerformance } from '@/components/uploaded-performance'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { MeasuredPost } from '@/lib/performance'

const day = (n: number) => `2026-12-0${n}T03:00:00.000Z`
const row = (n: number, platform: string, views?: number): UploadedData =>
  ({
    id: `${platform}-${n}`, itemId: `c${n}`, itemName: `Item ${n}`, contentCode: `00${n}-R`, platform,
    socialAccountId: 'a', accountName: 'livou', linkUpload: 'https://x', uploadedAt: day(n), notes: null,
    products: [{ id: 'p', name: 'Lip Tint' }], ...(views === undefined ? {} : { latestMetrics: { views } }),
  }) as UploadedData
const measured = ({ id, platform, uploadedAt, latestMetrics }: UploadedData): MeasuredPost => ({
  id, platform, uploadedAt, accountId: 'a', checkpoints: latestMetrics ? { 7: { views: latestMetrics.views } } : {},
})

const ROWS = [
  row(1, 'tiktok', 100), row(2, 'tiktok', 110), row(3, 'tiktok', 90), row(4, 'tiktok', 300),
  row(4, 'shopee', 40), row(1, 'instagram'),
]
const opened = vi.fn()

beforeEach(() => {
  opened.mockClear()
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ posts: ROWS.map(measured) })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function show() {
  render(
    <TooltipProvider>
      <UploadedPerformance rows={ROWS} onOpenHistory={opened} />
    </TooltipProvider>,
  )
  return screen.findByRole('table')
}

it('lines up every Content with the platforms it went out on, and says what stands out', async () => {
  const table = await show()
  const [, newest] = within(table).getAllByRole('row')
  expect(within(newest).getByText('004-R')).toBeTruthy()
  expect(within(newest).getByRole('button', { name: /TikTok: 300, di atas biasanya: akun ini biasanya 100 views di hari ke-7 \(dari 3 postingan\)/ })).toBeTruthy()
  // One Shopee post has nothing to be compared with yet; the number is still shown.
  expect(within(newest).getByRole('button', { name: /Shopee: 40, belum cukup postingan/ })).toBeTruthy()
  expect(within(newest).getByLabelText('Tidak diunggah')).toBeTruthy()
})

it('opens the measurement history from a number, and totals each platform', async () => {
  const table = await show()
  fireEvent.click(within(table).getByRole('button', { name: /TikTok: 300/ }))
  expect(opened).toHaveBeenCalledWith(ROWS[3])
  expect(screen.getByText('600')).toBeTruthy()
  expect(screen.getByText('4 dari 4 postingan terukur')).toBeTruthy()
  expect(screen.getByText('0 dari 1 postingan terukur')).toBeTruthy()
})

it('offers a retry when the comparison cannot be loaded', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 500 })))
  render(<UploadedPerformance rows={ROWS} onOpenHistory={opened} />)
  expect(await screen.findByRole('button', { name: 'Coba lagi' })).toBeTruthy()
})
