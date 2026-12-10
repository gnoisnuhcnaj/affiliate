'use client'

import { MAX_VIDEO_BYTES, planParts } from '@/lib/video-upload'

/** The three presigned-multipart endpoints a video upload flows through. */
export interface VideoUploadEndpoints {
  initiate: string
  complete: string
  abort: string
}

/** PUT one part straight to the bucket, reporting incremental bytes. */
function putPart(
  url: string,
  chunk: Blob,
  onLoaded: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload dibatalkan', 'AbortError'))
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    const onAbort = () => xhr.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onLoaded(e.loaded)
    }
    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort)
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Upload bagian video gagal (${xhr.status})`))
        return
      }
      // R2 exposes the part ETag only if bucket CORS lists ETag in ExposeHeaders.
      const etag = xhr.getResponseHeader('ETag') ?? xhr.getResponseHeader('etag')
      if (!etag) {
        reject(new Error('ETag part tidak terbaca — pastikan CORS bucket mengekspos header ETag'))
        return
      }
      resolve(etag.replace(/"/g, ''))
    }
    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(new Error('Koneksi terputus saat upload video'))
    }
    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(new DOMException('Upload dibatalkan', 'AbortError'))
    }
    xhr.send(chunk)
  })
}

/**
 * Presigned multipart flow: initiate → PUT parts → complete; aborts on any
 * failure so billed orphan parts never linger. onProgress reports 0..99 while
 * parts stream up (100 is implied by completion).
 */
export async function uploadVideoMultipart(
  file: File,
  endpoints: VideoUploadEndpoints,
  onProgress?: (percent: number) => void,
  onStage?: (stage: 'preparing' | 'uploading' | 'confirming', bytes?: { loadedBytes: number; totalBytes: number }) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (file.size > MAX_VIDEO_BYTES) throw new Error('Ukuran video maksimal 500MB')

  onStage?.('preparing')
  const initRes = await fetch(endpoints.initiate, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ size: file.size, contentType: file.type }),
    signal,
  })
  const initData = await initRes.json()
  if (!initRes.ok) throw new Error(initData.error ?? 'Gagal memulai upload video')

  const { key, uploadId, urls } = initData as { key: string; uploadId: string; urls: string[] }
  try {
    const parts = planParts(file.size)
    let doneBytes = 0
    const completed: Array<{ partNumber: number; etag: string }> = []
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const etag = await putPart(
        urls[i],
        file.slice(part.start, part.end),
        (loaded) => {
          onProgress?.(Math.min(99, Math.round(((doneBytes + loaded) / file.size) * 100)))
          onStage?.('uploading', { loadedBytes: Math.min(file.size, doneBytes + loaded), totalBytes: file.size })
        },
        signal,
      )
      doneBytes += part.end - part.start
      completed.push({ partNumber: part.partNumber, etag })
    }
    onStage?.('confirming')
    const completeRes = await fetch(endpoints.complete, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, uploadId, parts: completed }),
      signal,
    })
    if (!completeRes.ok) throw new Error('Gagal menyelesaikan upload video')
    return key
  } catch (error) {
    // Never leave billed orphan parts behind.
    void fetch(endpoints.abort, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, uploadId }),
    })
    throw error
  }
}

/**
 * Remove already-sealed video objects that no content row ever claimed.
 *
 * Distinct from abort: abort cancels an upload still in flight, whereas these
 * objects are fully written (the `complete` call already returned), so only a
 * DeleteObject frees them. Call this when the request that would have recorded
 * the keys fails — otherwise the bytes stay billed and invisible in the UI.
 *
 * Best-effort by design — cleanup must never mask the original error, so
 * failures are logged and swallowed rather than thrown.
 */
export async function discardUploadedVideos(keys: string[]): Promise<void> {
  const wanted = keys.filter(Boolean)
  if (wanted.length === 0) return
  await Promise.all(
    wanted.map(async (key) => {
      try {
        const res = await fetch('/api/videos/discard', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ key }),
        })
        if (!res.ok) {
          console.error('Gagal membuang objek video', key, res.status)
        }
      } catch (error) {
        console.error('Gagal membuang objek video', key, error)
      }
    }),
  )
}
