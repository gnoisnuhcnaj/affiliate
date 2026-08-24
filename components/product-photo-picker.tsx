'use client'

import { useRef } from 'react'
import { Button } from '@/components/ui/button'

/**
 * Standalone 9:16 photo picker card — its own component, rendered OUTSIDE the
 * form card. Visual language mirrors the carousel card (rounded-[38px] frame,
 * letterbox backdrop flipping per theme, contained image) so the preview
 * looks exactly like the final card in Content.
 *
 * Single-file mode (Upload Foto): one preview, "Ganti foto" swaps it.
 * Queue mode (Register Produk): pass multiple + onDelete to get "+ Tambah"
 * and "Hapus" buttons on the preview pane; the thumbnail strip lives beside
 * the card (ProductPhotoStrip) and owns selection/reorder state upstream.
 */
export function ProductPhotoPicker({
  previewUrl,
  onPickFiles,
  invalid,
  multiple = false,
  fileCount = 1,
  label = 'foto',
  onDelete,
}: {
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
}) {
  const inputRef = useRef<HTMLInputElement>(null)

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
        {...(multiple ? { multiple: true } : {})}
        className="hidden"
        onChange={(e) => {
          onPickFiles(e.target.files)
          if (inputRef.current) inputRef.current.value = ''
        }}
      />
      {previewUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrl} alt={`Preview ${label}`} className="h-full w-full object-contain" />
          <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/70 to-transparent" />
          {onDelete ? (
            <div className="absolute inset-x-0 bottom-4 flex justify-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full px-4"
                onClick={() => inputRef.current?.click()}
              >
                + Tambah{fileCount > 0 ? ` (${fileCount})` : ''}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full px-4 text-destructive hover:text-destructive"
                onClick={onDelete}
              >
                Hapus
              </Button>
            </div>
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
          className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 text-white transition-colors hover:bg-white/10 dark:text-black dark:hover:bg-black/5"
        >
          <span className="text-3xl">＋</span>
          <span className="text-sm font-medium">Pilih foto 9:16</span>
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
