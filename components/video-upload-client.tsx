'use client'

import { MAX_VIDEO_BYTES, planParts } from '@/lib/video-upload'

/** The three presigned-multipart endpoints a video upload flows through. */
export interface VideoUploadEndpoints {
  initiate: string
  complete: string
  abort: string
}

/** PUT one part straight to the bucket, reporting incremental bytes. */
function putPart(url: string, chunk: Blob, onLoaded: (loaded: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onLoaded(e.loaded)
    }
    xhr.onload = () => {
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
    xhr.onerror = () => reject(new Error('Koneksi terputus saat upload video'))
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
): Promise<string> {
  if (file.size > MAX_VIDEO_BYTES) throw new Error('Ukuran video maksimal 500MB')

  const initRes = await fetch(endpoints.initiate, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ size: file.size, contentType: file.type }),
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
      const etag = await putPart(urls[i], file.slice(part.start, part.end), (loaded) => {
        onProgress?.(Math.min(99, Math.round(((doneBytes + loaded) / file.size) * 100)))
      })
      doneBytes += part.end - part.start
      completed.push({ partNumber: part.partNumber, etag })
    }
    const completeRes = await fetch(endpoints.complete, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, uploadId, parts: completed }),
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
