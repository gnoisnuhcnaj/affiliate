import { Image as ImageIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

const COLLAGE_SIZE = 9

/**
 * Collection card cover: a 3x3 collage of album photos in position order.
 * Fewer than 9 photos leave visible empty cells; more than 9 blurs the last
 * cell with a "+N" overflow badge; an empty album shows a placeholder icon.
 */
export function CollectionCollage({ filenames, name }: { filenames: string[]; name: string }) {
  if (filenames.length === 0) {
    return (
      <div className="mb-3 flex aspect-square w-full items-center justify-center rounded-md bg-muted text-muted-foreground">
        <ImageIcon className="size-8" aria-label="Belum ada foto" />
      </div>
    )
  }

  const overflow = filenames.length - COLLAGE_SIZE
  const visible = filenames.slice(0, COLLAGE_SIZE)

  return (
    <div className="mb-3 grid w-full grid-cols-3 gap-0.5 overflow-hidden rounded-md">
      {Array.from({ length: COLLAGE_SIZE }, (_, i) => {
        const filename = visible[i]
        if (!filename) {
          return <div key={`empty-${i}`} className="aspect-square bg-muted" />
        }
        const isOverflowCell = i === COLLAGE_SIZE - 1 && overflow > 0
        return (
          <div key={filename} className="relative aspect-square">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/photos/${filename}`} alt={name} className={cn('h-full w-full object-cover', isOverflowCell && 'blur-sm')} />
            {isOverflowCell && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-sm font-semibold text-white">
                +{overflow}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
