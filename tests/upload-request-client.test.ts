import { afterEach, describe, expect, it, vi } from 'vitest'
import { postFormWithProgress } from '@/components/upload-request-client'

afterEach(() => vi.unstubAllGlobals())
describe('HTTP upload progress is not storage completion', () => {
  it('waits for server response after request bytes reach 100%', async () => {
    const xhr = { open: vi.fn(), send: vi.fn(), upload: { onprogress: null as null | ((event: { loaded: number; total: number; lengthComputable: boolean }) => void), onload: null as null | (() => void) }, onload: null as null | (() => void), onerror: null, onabort: null, status: 201, responseText: '{"added":["content"]}' }
    vi.stubGlobal('XMLHttpRequest', function () { return xhr })
    const progress = vi.fn()
    let done = false
    const result = postFormWithProgress('/api/contents', new FormData(), progress).then(response => { done = true; return response })
    xhr.upload.onprogress!({ loaded: 100, total: 100, lengthComputable: true })
    xhr.upload.onload!()
    await Promise.resolve()
    expect(done).toBe(false)
    expect(progress).toHaveBeenLastCalledWith(null)
    xhr.onload!()
    expect((await result).status).toBe(201)
    expect(xhr.upload.onprogress).toBeNull()
  })
  it('rejects a disconnected upload as unconfirmed and clears handlers', async () => {
    const xhr = { open: vi.fn(), send: vi.fn(), upload: { onprogress: null, onload: null }, onload: null, onerror: null as null | (() => void), onabort: null, status: 0, responseText: '' }
    vi.stubGlobal('XMLHttpRequest', function () { return xhr })
    const pending = postFormWithProgress('/api/contents', new FormData(), vi.fn())
    xhr.onerror!()
    await expect(pending).rejects.toThrow('belum terkonfirmasi')
    expect(xhr.onerror).toBeNull()
  })
  it('preserves HTTP failure responses without treating sent bytes as success', async () => {
    const xhr = { open: vi.fn(), send: vi.fn(), upload: { onprogress: null, onload: null }, onload: null as null | (() => void), onerror: null, onabort: null, status: 503, responseText: 'upstream unavailable' }
    vi.stubGlobal('XMLHttpRequest', function () { return xhr })
    const pending = postFormWithProgress('/api/contents', new FormData(), vi.fn())
    xhr.onload!()
    const response = await pending
    expect(response.ok).toBe(false)
    expect(response.status).toBe(503)
    await expect(response.json()).rejects.toThrow()
  })
})
