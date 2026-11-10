// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCreatorLinkValidation } from '@/hooks/use-creator-link-validation'
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })
const a = 'https://drive.google.com/file/d/FILE_ONE001/view'
const b = 'https://drive.google.com/file/d/FILE_TWO002/view'
describe('inline Drive link checks', () => {
  it('debounces checks and invalidates old success immediately when URL changes', async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }))
    vi.stubGlobal('fetch', network)
    const { result, rerender } = renderHook(({ url }) => useCreatorLinkValidation([url], 'single_photo'), { initialProps: { url: a } })
    expect(network).not.toHaveBeenCalled()
    expect(result.current.allValid).toBe(false)
    await waitFor(() => expect(result.current.allValid).toBe(true), { timeout: 2000 })
    rerender({ url: b })
    expect(result.current.allValid).toBe(false)
    expect(result.current.states[0].status).toBe('checking')
  })
  it('ignores stale network results after a link is replaced', async () => {
    let resolve: ((value: Response) => void) | undefined
    const network = vi.fn<typeof fetch>().mockImplementation(() => new Promise(done => { resolve = done }))
    vi.stubGlobal('fetch', network)
    const { result, rerender } = renderHook(({ url }) => useCreatorLinkValidation([url], 'reel'), { initialProps: { url: a } })
    await waitFor(() => expect(network).toHaveBeenCalledOnce(), { timeout: 2000 })
    rerender({ url: b })
    await act(async () => { resolve?.(Response.json({ ok: true })); await Promise.resolve() })
    expect(result.current.allValid).toBe(false)
  })
  it('keeps Slide 1 green without another probe when Slide 2 changes', async () => {
    const network = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true }))
    vi.stubGlobal('fetch', network)
    const { result, rerender } = renderHook(({ second }) => useCreatorLinkValidation([a, second], 'carousel'), { initialProps: { second: '' } })
    await waitFor(() => expect(result.current.states[0].status).toBe('valid'), { timeout: 2000 })
    rerender({ second: b })
    expect(result.current.states[0].status).toBe('valid')
    await waitFor(() => expect(result.current.allValid).toBe(true), { timeout: 2000 })
    expect(network).toHaveBeenCalledTimes(2)
    expect(network.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).url)).toEqual([a, b])
  })
  it('rejects duplicate URLs locally and reports provider errors without accepting success', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: 'File tidak publik' }, { status: 422 })))
    const { result } = renderHook(() => useCreatorLinkValidation([a, a], 'carousel'))
    await waitFor(() => expect(result.current.states[0].status).toBe('error'), { timeout: 2000 })
    expect(result.current.states[0].error).toBe('File tidak publik')
    expect(result.current.states[1].error).toContain('slide sebelumnya')
    expect(result.current.allValid).toBe(false)
  })
})
