'use client'

import type { TransferProgress } from './operation-progress'

/** Progress describes the HTTP request bytes, not the server's storage commit. */
export function postFormWithProgress(url: string, form: FormData, onProgress: (bytes: TransferProgress | null) => void): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.upload.onprogress = event => onProgress({ loadedBytes: event.loaded, totalBytes: event.lengthComputable ? event.total : undefined })
    xhr.upload.onload = () => onProgress(null)
    const cleanup = () => { xhr.upload.onprogress = null; xhr.upload.onload = null; xhr.onload = null; xhr.onerror = null; xhr.onabort = null }
    xhr.onload = () => { const status = xhr.status; const text = xhr.responseText; cleanup(); if (!status) { reject(new Error('Upload belum terkonfirmasi. Periksa status sebelum mengulangi.')); return } resolve(new Response(text, { status })) }
    xhr.onerror = xhr.onabort = () => { cleanup(); reject(new Error('Koneksi terputus; hasil upload belum terkonfirmasi.')) }
    xhr.send(form)
  })
}
