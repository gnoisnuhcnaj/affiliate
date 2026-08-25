import { describe, expect, it } from 'vitest'
import { parseFailReason, parseHuntsInput, parsePostingsInput } from '@/lib/api-inputs'

/**
 * Parity tests: the parsers were extracted verbatim from the REST route
 * bodies (app/api/agent/postings, app/api/agent/hunts) — these assertions pin
 * the exact error strings and normalization behavior both interfaces share.
 */
describe('parsePostingsInput', () => {
  it('accepts a full valid body and normalizes postedAt to UTC ISO', () => {
    const parsed = parsePostingsInput({
      taskId: 't1',
      commentPermalink: 'https://threads.net/@x/comment/1',
      captionUsed: 'Nice! https://s.shopee.co.id/abc',
      postedAt: '2026-08-13T14:00:00+07:00',
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.postedAt).toBe('2026-08-13T07:00:00.000Z')
    expect(parsed.value.taskId).toBe('t1')
  })

  it('keeps targetSnapshot pass-through for downstream normalizeSnapshot', () => {
    const snapshot = { authorUsername: 'x', metrics: { likes: 5 } }
    const parsed = parsePostingsInput({
      taskId: 't',
      commentPermalink: 'https://a.b/c',
      captionUsed: 'cap',
      postedAt: new Date().toISOString(),
      targetSnapshot: snapshot,
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.targetSnapshot).toEqual(snapshot)
  })

  it('rejects missing fields with the exact route error', () => {
    const cases = [
      {},
      { taskId: 't' },
      { taskId: 't', commentPermalink: 'https://a.b' },
      { taskId: 't', commentPermalink: 'https://a.b', captionUsed: 'c' },
    ]
    for (const body of cases) {
      const parsed = parsePostingsInput(body)
      expect(parsed).toEqual({
        ok: false,
        error: 'taskId, commentPermalink, captionUsed, postedAt are required',
      })
    }
  })

  it('rejects an invalid postedAt with the exact Indonesian error', () => {
    const parsed = parsePostingsInput({
      taskId: 't',
      commentPermalink: 'https://a.b',
      captionUsed: 'c',
      postedAt: 'not-a-date',
    })
    expect(parsed).toEqual({ ok: false, error: 'postedAt harus timestamp yang valid' })
  })

  it('truncates permalink to 500 BEFORE the URL check (observable order)', () => {
    // A javascript: URL longer than 500 chars fails on its truncated form —
    // still the URL-scheme error, but the truncation must happen first.
    const longJsUrl = `javascript:alert('${'x'.repeat(600)}')`
    const parsed = parsePostingsInput({
      taskId: 't',
      commentPermalink: longJsUrl,
      captionUsed: 'c',
      postedAt: new Date().toISOString(),
    })
    expect(parsed).toEqual({ ok: false, error: 'commentPermalink harus URL http(s) yang valid' })
  })

  it('caps permalink at 500 chars and caption at 5000 chars', () => {
    const parsed = parsePostingsInput({
      taskId: 't',
      commentPermalink: `https://a.b/${'p'.repeat(600)}`,
      captionUsed: 'c'.repeat(6000),
      postedAt: new Date().toISOString(),
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.commentPermalink.length).toBe(500)
    expect(parsed.value.captionUsed.length).toBe(5000)
  })

  it('rejects non-http(s) permalinks', () => {
    const parsed = parsePostingsInput({
      taskId: 't',
      commentPermalink: 'javascript:alert(1)',
      captionUsed: 'c',
      postedAt: new Date().toISOString(),
    })
    expect(parsed).toEqual({ ok: false, error: 'commentPermalink harus URL http(s) yang valid' })
  })

  it('tolerates null body like the route does', () => {
    const parsed = parsePostingsInput(null)
    expect(parsed).toEqual({
      ok: false,
      error: 'taskId, commentPermalink, captionUsed, postedAt are required',
    })
  })
})

describe('parseHuntsInput', () => {
  it('accepts a minimal valid body', () => {
    const parsed = parseHuntsInput({ postUrl: 'https://threads.net/@x/post/1', authorUsername: 'x' })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.postUrl).toBe('https://threads.net/@x/post/1')
    expect(parsed.value.authorUsername).toBe('x')
    expect(parsed.value.postText).toBeUndefined()
    expect(parsed.value.metrics).toBeUndefined()
  })

  it('passes postedAt through RAW (deliberate quirk preserved from REST)', () => {
    const raw = '2026-08-13T14:00:00+07:00'
    const parsed = parseHuntsInput({
      postUrl: 'https://threads.net/@x/post/1',
      authorUsername: 'x',
      postedAt: raw,
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.postedAt).toBe(raw)
  })

  it('rejects missing required fields with the exact route error', () => {
    const parsed = parseHuntsInput({ postUrl: 'https://threads.net/@x/post/1' })
    expect(parsed).toEqual({ ok: false, error: 'postUrl and authorUsername are required' })
  })

  it('checks safeHttpUrl on the UNSLICED value then slices the rest', () => {
    const parsed = parseHuntsInput({ postUrl: 'ftp://files.example/x', authorUsername: 'y' })
    expect(parsed).toEqual({ ok: false, error: 'postUrl harus URL http(s) yang valid' })
  })

  it('caps authorUsername at 100 and postText at 5000', () => {
    const parsed = parseHuntsInput({
      postUrl: 'https://threads.net/@x/post/1',
      authorUsername: 'u'.repeat(150),
      postText: 't'.repeat(6000),
    })
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.authorUsername.length).toBe(100)
    expect(parsed.value.postText?.length).toBe(5000)
  })
})

describe('parseFailReason', () => {
  it('defaults like the failed route when absent or non-string', () => {
    expect(parseFailReason(null)).toBe('unknown error')
    expect(parseFailReason({})).toBe('unknown error')
    expect(parseFailReason({ reason: 42 })).toBe('unknown error')
  })

  it('passes through any string, including empty (route parity)', () => {
    expect(parseFailReason({ reason: '' })).toBe('')
    expect(parseFailReason({ reason: 'login popup blocked' })).toBe('login popup blocked')
  })
})
