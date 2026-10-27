'use client'

import { useEffect, useState } from 'react'
import { OperationProgress } from './operation-progress'
import { Button } from '@/components/ui/button'

export function DrivePreview({ src, sourceUrl, title, miniature = false }: { src: string; sourceUrl: string; title: string; miniature?: boolean }) {
  return <PreviewFrame key={src} src={src} sourceUrl={sourceUrl} title={title} miniature={miniature} />
}
function PreviewFrame({ src, sourceUrl, title, miniature }: { src: string; sourceUrl: string; title: string; miniature: boolean }) {
  const [state, setState] = useState<'loading' | 'slow' | 'loaded'>('loading')
  useEffect(() => { const timer = setTimeout(() => setState(before => before === 'loaded' ? before : 'slow'), 15000); return () => clearTimeout(timer) }, [])
  return <><iframe title={title} src={src} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-presentation" allow="fullscreen" allowFullScreen onLoad={() => setState('loaded')} style={miniature ? { width: 384, height: 672, transform: 'scale(0.3333333333)', transformOrigin: 'top left' } : undefined} className="absolute inset-0 h-full w-full rounded-lg border" />{state !== 'loaded' && <div className="absolute inset-0 flex items-center justify-center bg-background/95 p-4"><div className="flex w-full max-w-xs flex-col gap-3">{state === 'loading' ? <OperationProgress label="Memuat preview…" /> : <p role="status" className="text-sm text-muted-foreground">Preview membutuhkan waktu lebih lama.</p>}<Button asChild size="sm" variant="outline"><a href={sourceUrl} target="_blank" rel="noopener noreferrer">Buka di Google Drive</a></Button></div></div>}</>
}
