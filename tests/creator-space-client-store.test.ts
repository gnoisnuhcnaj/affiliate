import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCreatorSpaceStore } from '@/hooks/use-creator-space-events'

class FakeSource extends EventTarget {
  static sources: FakeSource[] = []
  onerror: (() => void) | null = null
  close = vi.fn()
  constructor(public url: string) { super(); FakeSource.sources.push(this) }
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); FakeSource.sources = [] })
describe('shared Creator Space transport lifecycle', () => {
  it('shares one connection, deduplicates live events, never replays hidden messages and cleans up', () => {
    vi.useFakeTimers()
    const document = Object.assign(new EventTarget(), { hidden: false })
    vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('document', document)
    vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('EventSource', FakeSource)
    const store = createCreatorSpaceStore('staff')
    const first = store.subscribe(vi.fn()), second = store.subscribe(vi.fn())
    const receive = vi.fn(), unlisten = store.onMessage(receive)
    expect(FakeSource.sources).toHaveLength(1)
    const source = FakeSource.sources[0]
    source.dispatchEvent(new Event('resync'))
    expect(receive).not.toHaveBeenCalled()
    const message = (id: string) => new MessageEvent('discussion-message', { data: JSON.stringify({ messageId: id, submissionId: 's', revisionId: 'r', submissionCode: 'QC', authorName: 'Creator', body: 'Message', createdAt: '2026-10-25T00:00:00Z', sequence: 1 }) })
    source.dispatchEvent(message('one')); source.dispatchEvent(message('one'))
    expect(receive).toHaveBeenCalledTimes(1)
    document.hidden = true; source.dispatchEvent(message('hidden'))
    document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); source.dispatchEvent(message('hidden'))
    expect(receive).toHaveBeenCalledTimes(1)
    first(); expect(source.close).not.toHaveBeenCalled()
    second(); unlisten()
    expect(source.close).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(store.snapshot().connection).toBe('connecting')
  })
  it('cancels queued refresh work on access revocation', () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
    vi.stubGlobal('navigator', { onLine: true }); vi.stubGlobal('EventSource', FakeSource)
    const store = createCreatorSpaceStore('staff'), listener = vi.fn()
    const stop = store.subscribe(listener)
    FakeSource.sources[0].dispatchEvent(new Event('change'))
    FakeSource.sources[0].dispatchEvent(new Event('access-revoked'))
    const calls = listener.mock.calls.length
    vi.advanceTimersByTime(200)
    expect(listener).toHaveBeenCalledTimes(calls)
    expect(store.snapshot().connection).toBe('denied')
    stop()
  })
})
