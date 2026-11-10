'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { CreatorSpaceMediaPreview, type CreatorSpacePreviewMedia } from './creator-space-media-preview'

export function CreatorSpaceFolderInspection({ sourceUrl, onReady }: { sourceUrl: string; onReady: (sourceUrl: string) => void }) {
  const [media, setMedia] = useState<CreatorSpacePreviewMedia[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const inspect = async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true); setError(''); setMedia([]); onReady('')
    try {
      const response = await fetch('/api/creator-space/submissions/inspect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ driveUrl: sourceUrl }), signal: controller.signal })
      const body: { media?: CreatorSpacePreviewMedia[]; error?: string } = await response.json()
      if (!response.ok || !body.media?.length) throw new Error(body.error ?? 'Folder tidak dapat dibaca.')
      if (controller.signal.aborted) return
      setMedia(body.media); onReady(sourceUrl)
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Folder tidak dapat dibaca.') }
    finally { if (!controller.signal.aborted) setLoading(false) }
  }
  return <div className="flex min-w-0 flex-col gap-3">
    <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void inspect()}>{loading ? 'Memeriksa folder…' : media.length ? 'Baca ulang folder' : 'Baca folder'}</Button>
    {error && <FieldError>{error}</FieldError>}
    {!!media.length && <><p className="text-sm text-muted-foreground">Carousel · {media.length} media. Periksa urutan sebelum mengirim.</p><div className="relative aspect-[4/3] min-w-0"><CreatorSpaceMediaPreview media={media} title="Preview folder sebelum kirim" /></div></>}
  </div>
}
