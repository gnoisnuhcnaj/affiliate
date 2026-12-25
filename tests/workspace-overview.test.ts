import { describe, expect, it } from 'vitest'
import {
  buildOverviewPlatforms,
  buildOverviewTodos,
  sumPerformance,
  type OverviewPlatform,
  type OverviewStageRow,
} from '@/lib/workspace-overview'
import type { WorkspacePlatformChip } from '@/lib/workspace-rows'

type Stage = OverviewStageRow['stages'][number]

const chip = (platform: string, partial: Partial<WorkspacePlatformChip> = {}): WorkspacePlatformChip => ({
  platform, state: 'waiting', row: null, upload: null, ...partial,
})
const stage = (partial: Partial<Stage>): Stage => ({
  kind: 'main', status: 'pending', resultUrl: null, resultAt: null, scheduledAt: null, failureCode: null, ...partial,
})
const queue = (platform: string, ...stages: Stage[]): OverviewStageRow => ({ id: `q-${platform}`, platform, stages })
const one = (platform: string, chips: Partial<WorkspacePlatformChip>, ...stages: Stage[]) =>
  buildOverviewPlatforms([chip(platform, chips)], stages.length ? [queue(platform, ...stages)] : [])[0]

const upload = {
  platform: 'tiktok', accountUsername: 'livou', accountArchived: false,
  uploadedAt: '2026-12-20', linkUpload: 'https://tiktok.com/1',
}

describe('buildOverviewPlatforms', () => {
  it('reads a recorded publication as posted, with its date and link', () => {
    expect(one('tiktok', { state: 'completed', upload })).toEqual({
      platform: 'tiktok', state: 'posted', at: '2026-12-20', url: 'https://tiktok.com/1', comment: null,
    })
  })

  it('tells a schedule apart from a submission in flight', () => {
    expect(one('shopee', { state: 'progress' }, stage({ status: 'progress', scheduledAt: '2026-12-26T03:00:00Z' })))
      .toMatchObject({ state: 'scheduled', at: '2026-12-26T03:00:00Z' })
    expect(one('shopee', { state: 'progress' }, stage({ status: 'submitting' }))).toMatchObject({ state: 'working' })
  })

  it('separates a missed schedule, a failure and an unknown result', () => {
    expect(one('shopee', {}, stage({ status: 'failed', failureCode: 'missed_schedule_window' })).state).toBe('missed')
    expect(one('shopee', {}, stage({ status: 'failed' })).state).toBe('failed')
    expect(one('shopee', {}, stage({ status: 'unknown' })).state).toBe('check')
  })

  it('reports a Facebook comment as owed but never a Threads one', () => {
    const stages = [stage({ status: 'completed' }), stage({ kind: 'comment' })]
    expect(one('facebook', {}, ...stages)).toMatchObject({ state: 'posted', comment: 'owed' })
    expect(one('threads', {}, ...stages)).toMatchObject({ state: 'posted', comment: null })
  })

  it('falls back to the chip when a row has no stage detail', () => {
    expect(one('threads', { state: 'failed' }).state).toBe('failed')
    expect(one('threads', { state: 'auto-ig' }).state).toBe('cross-post')
    expect(one('threads', { state: 'no-account' }).state).toBe('no-account')
    expect(one('threads', { state: 'pending' }).state).toBe('waiting')
  })

  it('lets the row furthest along speak for a platform', () => {
    const [result] = buildOverviewPlatforms([chip('shopee')], [
      queue('shopee', stage({ status: 'pending' })),
      queue('shopee', stage({ status: 'completed', resultUrl: 'https://shopee/1' })),
    ])
    expect(result).toMatchObject({ state: 'posted', url: 'https://shopee/1' })
  })
})

const platform = (name: string, state: OverviewPlatform['state'], comment: OverviewPlatform['comment'] = null): OverviewPlatform =>
  ({ platform: name, state, at: null, url: null, comment })
const row = { accountUsername: 'livou', products: [{ id: 'p', productName: 'Serum', brand: 'Livou', shopeeLink: '', tiktokLink: null }], tiktokCartStatus: null }
const ready = { captionReady: true, commentReady: true, missingLinks: [] }
const keys = (input: Partial<Parameters<typeof buildOverviewTodos>[0]>) =>
  buildOverviewTodos({ row, platforms: [], draft: ready, tiktokCart: null, ...input }).map((todo) => todo.key)

describe('buildOverviewTodos', () => {
  it('is empty when everything reachable is out', () => {
    expect(keys({
      platforms: [platform('tiktok', 'posted'), platform('threads', 'cross-post'), platform('shopee', 'no-account')],
      draft: { captionReady: false, commentReady: false, missingLinks: ['Serum'] },
    })).toEqual([])
  })

  it('lists preparation before the schedule', () => {
    expect(keys({
      row: { ...row, products: [] },
      platforms: [platform('shopee', 'waiting'), platform('threads', 'waiting')],
      draft: { captionReady: false, commentReady: false, missingLinks: ['Serum'] },
    })).toEqual(['products', 'caption', 'comment', 'links', 'schedule'])
  })

  it('asks for the account first and does not suggest scheduling without one', () => {
    expect(keys({ row: { ...row, accountUsername: null }, platforms: [platform('shopee', 'no-account')] })).toEqual(['account'])
  })

  it('does not call a loading draft empty', () => {
    expect(keys({ platforms: [platform('shopee', 'scheduled')], draft: null })).toEqual([])
  })

  it('does not ask for link text when no platform uses it', () => {
    expect(keys({ platforms: [platform('shopee', 'waiting')], draft: { ...ready, commentReady: false } })).toEqual(['schedule'])
  })

  it('puts problems first', () => {
    const todos = buildOverviewTodos({
      row, draft: ready, tiktokCart: null,
      platforms: [platform('shopee', 'waiting'), platform('instagram', 'failed'), platform('facebook', 'posted', 'owed')],
    })
    expect(todos.map((todo) => todo.key)).toEqual(['failed-instagram', 'comment-facebook', 'schedule'])
    expect(todos[0]?.tone).toBe('problem')
  })

  it('mentions the TikTok cart only when that account can use one', () => {
    const tiktokCart = { productCount: 2, cartProductIds: ['p'], cartConfirmed: null }
    const platforms = [platform('tiktok', 'posted')]
    expect(keys({ platforms, tiktokCart })).toEqual([])
    expect(keys({ platforms, tiktokCart, row: { ...row, tiktokCartStatus: 'ready' } })).toEqual(['cart'])
    expect(keys({ platforms, tiktokCart: { ...tiktokCart, cartConfirmed: true }, row: { ...row, tiktokCartStatus: 'ready' } })).toEqual([])
  })
})

describe('sumPerformance', () => {
  it('adds identical keys only and keeps the oldest measurement time', () => {
    expect(sumPerformance([
      { platform: 'tiktok', metrics: { views: 100, likes: 5 }, delta: { views: 10 }, measuredAt: '2026-12-22' },
      { platform: 'instagram', metrics: { views: 50, reach: 40 }, delta: { views: -4 }, measuredAt: '2026-12-20' },
    ])).toEqual({ metrics: { views: 150, likes: 5, reach: 40 }, delta: { views: 6 }, measuredAt: '2026-12-20' })
  })
})
