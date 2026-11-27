'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from '@/components/ui/carousel'
import { Skeleton } from '@/components/ui/skeleton'
import { DrivePreview } from './drive-preview'

export interface CreatorSpacePreviewMedia { name: string; kind: 'photo' | 'video'; url: string; sourceUrl?: string; changed?: boolean }

/** Reuses the installed carousel; inactive videos unmount so playback cannot overlap. */
export function CreatorSpaceMediaPreview({ media, title }: { media: CreatorSpacePreviewMedia[]; title: string }) {
  const [api, setApi] = useState<CarouselApi>()
  const [selectedIndex, setSelectedIndex] = useState(0)
  useEffect(() => {
    if (!api) return
    const select = () => setSelectedIndex(api.selectedScrollSnap())
    select()
    api.on('select', select)
    api.on('reInit', select)
    return () => { api.off('select', select); api.off('reInit', select) }
  }, [api])
  if (!media.length) return <p className="text-sm text-muted-foreground">Media tidak tersedia.</p>
  return <div className="absolute inset-0 flex min-h-0 flex-col gap-2">
    <Carousel setApi={setApi} opts={{ loop: false }} aria-label={title} className="min-h-0 flex-1" >
      <CarouselContent wrapperClassName="h-full" className="ml-0 h-full">
        {media.map((item, index) => <CarouselItem key={item.url} className="relative h-full pl-0" aria-label={`Media ${index + 1}: ${item.name}`}>
          {index === selectedIndex ? item.sourceUrl ? <DrivePreview key={item.url} src={item.url} sourceUrl={item.sourceUrl} title={item.name} /> : <SnapshotMedia key={item.url} item={item} /> : <Skeleton className="h-full w-full" />}
        </CarouselItem>)}
      </CarouselContent>
      <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-2" aria-live="polite">{media.length > 1 && <Badge variant="secondary">{selectedIndex === 0 ? 'Cover' : `Slide ${selectedIndex + 1}`}</Badge>}{media[selectedIndex]?.changed && <Badge variant="secondary">Hasil revisi</Badge>}</div>
    </Carousel>
    <div className="flex shrink-0 items-center justify-between gap-2" aria-label="Navigasi carousel">
      <Button type="button" variant="outline" size="icon-sm" disabled={!api || selectedIndex === 0} onClick={() => api?.scrollPrev()} aria-label="Media sebelumnya"><ChevronLeftIcon /></Button>
      <span role="status" className="text-xs text-muted-foreground tabular-nums">{selectedIndex + 1} / {media.length}</span>
      <Button type="button" variant="outline" size="icon-sm" disabled={!api || selectedIndex >= media.length - 1} onClick={() => api?.scrollNext()} aria-label="Media berikutnya"><ChevronRightIcon /></Button>
    </div>
  </div>
}
function SnapshotMedia({ item }: { item: CreatorSpacePreviewMedia }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  if (state === 'error') return <div className="flex h-full flex-col items-center justify-center gap-3"><p className="text-sm">Media tidak dapat dimuat.</p><Button size="sm" variant="outline" onClick={() => { setRetry(value => value + 1); setState('loading') }}>Coba lagi</Button></div>
  return <>
    {state === 'loading' && <Skeleton aria-label="Memuat media…" className="absolute inset-0 h-full w-full" />}
    {item.kind === 'photo'
      ? <Image key={retry} src={item.url} alt={item.name} fill unoptimized sizes="(max-width: 768px) 100vw, 460px" className="object-contain" onLoad={() => setState('ready')} onError={() => setState('error')} />
      : <video key={retry} src={item.url} aria-label={item.name} controls playsInline preload="metadata" className="relative h-full w-full object-contain" onLoadedData={() => setState('ready')} onError={() => setState('error')} />}
  </>
}
