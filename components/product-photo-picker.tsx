'use client'

import { useRef } from 'react'
import { Button } from '@/components/ui/button'

/**
 * Standalone 9:16 photo picker card for Register Produk — its own component,
 * rendered OUTSIDE the form card. Visual language mirrors the carousel card
 * (rounded-[38px] frame, letterbox backdrop flipping per theme, contained
 * image) so the preview looks exactly like the final card in Content.
 */
export function ProductPhotoPicker({
  previewUrl,
  onPickFile,
  onClearFile,
  invalid,
}: {
  previewUrl: string | null
  onPickFile: (file: File | null) => void
  onClearFile: () => void
  /** Show the required-photo error overlay. */
  invalid?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  const clear = () => {
    onClearFile()
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    // Same sizing logic as the carousel card in product-carousel-modal.tsx:
    // height driven by viewport, width follows from the locked 9:16 ratio.
    // Stacked below lg (width-driven so it fits narrow screens); side by
    // side at lg+ where the viewport height leads.
    <div className="relative aspect-[9/16] h-auto w-full max-w-[340px] shrink-0 self-center overflow-hidden rounded-[38px] bg-black group dark:bg-white lg:h-[min(calc(100dvh-120px),853px)] lg:w-auto lg:max-w-none lg:self-auto">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
      />
      {previewUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrl} alt="Preview foto produk" className="h-full w-full object-contain" />
          <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 to-transparent" />
          <Button
            size="sm"
            variant="secondary"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4"
            onClick={clear}
          >
            Ganti foto
          </Button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Pilih foto produk"
          className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 text-white transition-colors hover:bg-white/10 dark:text-black dark:hover:bg-black/5"
        >
          <span className="text-3xl">＋</span>
          <span className="text-sm font-medium">Pilih foto 9:16</span>
        </button>
      )}
      {invalid && (
        <p className="absolute inset-x-0 top-3 text-center text-sm font-medium text-red-500 drop-shadow">
          Pilih foto produk terlebih dahulu.
        </p>
      )}
    </div>
  )
}
