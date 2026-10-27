'use client'

import { useEffect, useRef } from 'react'

/** Mirror the preview pane's frame without playing or intercepting reorder gestures. */
export function VideoStripThumbnail({ src, previewTime = 0 }: { src: string; previewTime?: number }) {
  const ref = useRef<HTMLVideoElement>(null)
  const syncFrame = (video: HTMLVideoElement) => {
    if (!Number.isFinite(video.duration) || video.duration <= 0) return
    const time = Math.max(0, Math.min(previewTime, video.duration))
    if (video.currentTime !== time) video.currentTime = time
  }
  useEffect(() => {
    const video = ref.current
    if (!video || video.readyState < 1 || !Number.isFinite(video.duration)) return
    const time = Math.max(0, Math.min(previewTime, video.duration))
    if (video.currentTime !== time) video.currentTime = time
  }, [previewTime, src])
  return <video
    ref={ref}
    src={src}
    muted
    playsInline
    preload="auto"
    aria-hidden
    onLoadedData={event => syncFrame(event.currentTarget)}
    className="pointer-events-none h-full w-full bg-black object-contain"
  />
}
