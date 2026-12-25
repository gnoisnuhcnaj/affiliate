'use client'

import { useRef } from 'react'
import { useTheme } from 'next-themes'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

/**
 * Standalone 9:16 photo picker card — its own component, rendered OUTSIDE the
 * form card. Visual language mirrors the carousel card (rounded-[38px] frame,
 * letterbox backdrop flipping per theme, contained image) so the preview
 * looks exactly like the final card in Content.
 *
 * Single-file mode (Upload Foto): one preview; with onDelete the filled state
 * shows ONLY the trash icon top-right — replacement = delete then pick again.
 * Queue mode (Register Produk): pass multiple + onDelete to get the iOS-glass
 * controls of the registered carousel pane — trash icon top-right ("Hapus"),
 * "+ Tambah" stadium bottom-right (24px inset, same material pair); the
 * thumbnail strip lives beside the card (ProductPhotoStrip) and owns
 * selection/reorder state upstream.
 */
export function ProductPhotoPicker({
  previewUrl,
  onPickFiles,
  invalid,
  multiple = false,
  fileCount = 1,
  label = 'foto',
  onDelete,
  accept = 'image/jpeg,image/png,image/webp',
  previewKind = 'photo',
  progress = null,
  onVideoPreviewFrame,
  className,
}: {
  /** Size overrides for a host that cannot give the card its 9:16 height. */
  className?: string
  /** Preview of the current (or most recent) selection; null shows the empty state. */
  previewUrl: string | null
  onPickFiles: (files: FileList | null) => void
  /** Show the required-photo error overlay. */
  invalid?: boolean
  /** Allow selecting several files at once (append semantics live upstream). */
  multiple?: boolean
  /** How many files are queued overall (multi-file mode badge). */
  fileCount?: number
  /** Noun for the empty-state copy, e.g. "foto produk". */
  label?: string
  /** When set, a "Hapus" button joins "+ Tambah" on the filled-state overlay. */
  onDelete?: () => void
  /** File-picker filter — defaults to images; pass a video list for reel media. */
  accept?: string
  /** Render the preview as a playable <video> instead of an <img>. */
  previewKind?: 'photo' | 'video'
  onVideoPreviewFrame?: (src: string, time: number) => void
  /** 0..100 upload bar over the preview (reel staging); null hides it. */
  progress?: number | null
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  // Pure-iOS Liquid Glass styling (same as product-carousel-modal.tsx): the
  // controls follow the THEME — light → milky glass, dark → charcoal glass.
  const { resolvedTheme } = useTheme()
  const isDarkTheme = resolvedTheme === 'dark'
  const glass = isDarkTheme
    ? 'border-black/10 bg-black/25 text-white hover:bg-black/35 hover:text-white!'
    : 'border-white/60 bg-white/45 text-black hover:bg-white/55 hover:text-black!'

  return (
    // Same sizing logic as the carousel card in product-carousel-modal.tsx:
    // height driven by viewport, width follows from the locked 9:16 ratio.
    // Stacked below lg (width-driven so it fits narrow screens); side by
    // side at lg+ where the viewport height leads.
    <div className={cn('relative aspect-[9/16] h-auto w-full max-w-[340px] shrink-0 self-center overflow-hidden rounded-[38px] bg-black group dark:bg-white lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto', className)}>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        {...(multiple ? { multiple: true } : {})}
        className="hidden"
        onChange={(e) => {
          onPickFiles(e.target.files)
          if (inputRef.current) inputRef.current.value = ''
        }}
      />
      {previewUrl ? (
        <>
          {previewKind === 'video' ? (
            <video
              key={previewUrl}
              src={previewUrl}
              controls
              playsInline
              preload="auto"
              onLoadedData={event => onVideoPreviewFrame?.(previewUrl, event.currentTarget.currentTime)}
              onSeeked={event => onVideoPreviewFrame?.(previewUrl, event.currentTarget.currentTime)}
              onPause={event => onVideoPreviewFrame?.(previewUrl, event.currentTarget.currentTime)}
              className="h-full w-full object-contain"
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={previewUrl} alt={`Preview ${label}`} className="h-full w-full object-contain" />
          )}
          <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 to-transparent" />
          {progress !== null && (
            <div className="absolute inset-x-6 bottom-24 z-20">
              <Progress value={progress} aria-label="Progres unggah video" />
            </div>
          )}
          {onDelete ? (
            <>
              {/* Top-right: delete the previewed slide — same corner, inset and
                  icon-button metrics as the carousel's X control. */}
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label="Hapus foto"
                className={`absolute top-6 right-6 z-20 rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 transition-colors ${glass}`}
                onClick={onDelete}
              >
                {/* Red icon reads as destructive at a glance; the color sits on
                    the svg itself so it beats the glass pair's inherited text
                    color without fighting its utility classes. */}
                <Trash2 className="text-destructive" />
              </Button>
              {/* Bottom-right: append more photos to the queue (queue mode only —
                  single-file mode replaces via delete + fresh pick). */}
              {multiple && (
                <Button
                  variant="ghost"
                  className={`absolute right-6 bottom-6 z-20 h-auto rounded-full border shadow-lg backdrop-blur-md backdrop-saturate-150 px-4 py-2 text-sm font-medium transition-colors ${glass}`}
                  onClick={() => inputRef.current?.click()}
                >
                  + Tambah{fileCount > 0 ? ` (${fileCount})` : ''}
                </Button>
              )}
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4"
              onClick={() => inputRef.current?.click()}
            >
              {multiple ? `+ Tambah foto${fileCount > 0 ? ` (${fileCount})` : ''}` : 'Ganti foto'}
            </Button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label={`Pilih ${label}`}
          className="flex h-full w-full cursor-pointer items-center justify-center text-white transition-colors hover:bg-white/10 dark:text-black dark:hover:bg-black/5"
        >
          {/* Icon-only affordance — the card itself reads as clickable. */}
          <span className="text-3xl">＋</span>
        </button>
      )}
      {invalid && (
        <p className="absolute inset-x-0 top-3 text-center text-sm font-medium text-red-500 drop-shadow">
          Pilih {label} terlebih dahulu.
        </p>
      )}
    </div>
  )
}
