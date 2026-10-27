'use client'

import { useState } from 'react'
import Image from 'next/image'
import { OperationProgress } from './operation-progress'

type PreviewProps = { src: string; kind: 'photo' | 'video'; onVideoPreviewFrame?: (src: string, time: number) => void }
export function StagedMediaPreview({ src, kind, onVideoPreviewFrame }: PreviewProps) {
  return <MediaPreview key={src} src={src} kind={kind} onVideoPreviewFrame={onVideoPreviewFrame} />
}
function MediaPreview({ src, kind, onVideoPreviewFrame }: PreviewProps) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  return <>{kind === 'video' ? <video src={src} controls playsInline className="h-full w-full object-contain" preload="auto" onLoadedData={event => { setState('ready'); onVideoPreviewFrame?.(src, event.currentTarget.currentTime) }} onSeeked={event => onVideoPreviewFrame?.(src, event.currentTarget.currentTime)} onPause={event => onVideoPreviewFrame?.(src, event.currentTarget.currentTime)} onError={() => setState('failed')} /> : <Image src={src} alt="Preview media yang sudah diunggah" fill unoptimized className="object-contain" onLoad={() => setState('ready')} onError={() => setState('failed')} />}{state !== 'ready' && <div className="absolute inset-0 flex items-center justify-center bg-background/95 p-4">{state === 'loading' ? <OperationProgress label="Memuat preview media…" /> : <p role="status" className="text-sm text-destructive">Preview belum dapat dimuat. Media yang tersimpan tidak dihapus.</p>}</div>}</>
}
