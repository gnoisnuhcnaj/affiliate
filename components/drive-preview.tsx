'use client'

import { useEffect, useState } from 'react'

export function DrivePreview({ src, sourceUrl: _sourceUrl, title, miniature = false }: { src: string; sourceUrl: string; title: string; miniature?: boolean }) {
  return <PreviewFrame key={src} src={src} title={title} miniature={miniature} />
}

function PreviewFrame({ src, title, miniature }: { src: string; title: string; miniature: boolean }) {
  const [state, setState] = useState<'loading' | 'slow' | 'loaded'>('loading')
  useEffect(() => {
    const timer = setTimeout(() => setState(before => before === 'loaded' ? before : 'slow'), 15000)
    return () => clearTimeout(timer)
  }, [])

  return (
    <>
      <iframe
        title={title}
        src={src}
        loading="lazy"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        allow="fullscreen"
        allowFullScreen
        onLoad={() => setState('loaded')}
        style={
          miniature
            ? {
                left: '50%',
                top: '50%',
                width: 384,
                height: 672,
                transform: 'translate(-50%, -50%) scale(0.3333333333)',
                transformOrigin: 'center center',
              }
            : undefined
        }
        className={
          miniature
            ? 'absolute rounded-lg border-0'
            : 'absolute inset-0 h-full w-full rounded-lg border-0'
        }
      />
      {state !== 'loaded' && (
        miniature ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/70">
            <span className="size-4 animate-spin rounded-full border-2 border-white/20 border-t-white/80" aria-hidden="true" />
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
            <div className="flex flex-col items-center gap-2 text-center">
              <span className="size-5 animate-spin rounded-full border-2 border-white/25 border-t-white/90" aria-hidden="true" />
              {state === 'slow' && (
                <p role="status" className="text-xs font-medium text-white/75">
                  Preview membutuhkan waktu lebih lama…
                </p>
              )}
            </div>
          </div>
        )
      )}
    </>
  )
}
