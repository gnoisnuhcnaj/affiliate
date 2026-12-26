import { expect, it, describe } from 'vitest'
import { judgePost, median, pickCheckpoints, type MeasuredPost } from '@/lib/performance'

const START = '2026-12-01T10:00:00.000Z'
const after = (days: number) => new Date(Date.parse(START) + days * 24 * 60 * 60_000).toISOString()
const shot = (days: number, views: number) => ({ measuredAt: after(days), metrics: { views } })

const post = (id: string, views: number | undefined, input: Partial<MeasuredPost> = {}): MeasuredPost => ({
  id, platform: 'tiktok', accountId: 'a', uploadedAt: START,
  checkpoints: views === undefined ? {} : { 7: { views } }, ...input,
})

describe('pickCheckpoints', () => {
  it('takes the measurement closest to each age and leaves out what was measured too far away', () => {
    expect(
      pickCheckpoints(START, [shot(0.7, 80), shot(1.1, 100), shot(3.4, 300), shot(12, 900), shot(27, 2000)]),
    ).toEqual({ 1: { views: 100 }, 3: { views: 300 }, 30: { views: 2000 } })
  })

  it('reads the upload times the forms store, and survives an unreadable one', () => {
    // A form stores WIB without a zone: 17.00 WIB is 10.00 UTC.
    expect(pickCheckpoints('2026-12-01T17:00', [shot(1, 5)])).toEqual({ 1: { views: 5 } })
    expect(pickCheckpoints('kapan-kapan', [shot(1, 5)])).toEqual({})
  })
})

describe('judgePost', () => {
  const peers = [post('p1', 100), post('p2', 120), post('p3', 5000)]

  it('compares with the median, so one viral post does not move the bar', () => {
    expect(judgePost(post('x', 240), [...peers, post('x', 240)], 'views')).toMatchObject({
      day: 7, usual: 120, peers: 3, ratio: 2, verdict: 'above',
    })
    expect(judgePost(post('x', 130), peers, 'views')?.verdict).toBe('usual')
    expect(judgePost(post('x', 60), peers, 'views')?.verdict).toBe('below')
  })

  it('stays silent until the account has enough posts of the same age on that platform', () => {
    expect(judgePost(post('x', 240), peers.slice(0, 2), 'views')).toBeNull()
    const elsewhere = [post('o1', 1, { accountId: 'b' }), post('o2', 1, { platform: 'shopee' }), post('o3', undefined)]
    expect(judgePost(post('x', 240), [...peers.slice(0, 2), ...elsewhere], 'views')).toBeNull()
    expect(judgePost(post('x', undefined), peers, 'views')).toBeNull()
  })

  it('judges at the oldest age reached, or at the age that was asked for', () => {
    const grown = (id: string, day1: number, day7: number) =>
      post(id, undefined, { checkpoints: { 1: { views: day1 }, 7: { views: day7 } } })
    const all = [grown('a', 10, 100), grown('b', 10, 100), grown('c', 10, 100), grown('x', 30, 100)]
    expect(judgePost(all[3], all, 'views')).toMatchObject({ day: 7, verdict: 'usual' })
    expect(judgePost(all[3], all, 'views', 1)).toMatchObject({ day: 1, verdict: 'above' })
  })
})

it('median handles even and empty lists', () => {
  expect(median([4, 1, 3, 2])).toBe(2.5)
  expect(median([])).toBeNull()
})
