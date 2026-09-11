'use client'

import { LockIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { CommentBlock } from '@/db/schema'
import type { PublicationLink } from '@/lib/publication-draft'

/**
 * The comment as an ordered list of blocks.
 *
 * Link blocks render the registry's URLs and carry no delete button — that is
 * the whole point: an operator writes text around the links, never over them.
 * Text blocks are ordinary editable blocks and can be added or removed freely.
 *
 * One links block may name a single product (`productId`), which is what lets
 * text sit BETWEEN links instead of only before or after them.
 */

export function CommentBlockEditor({
  blocks,
  links,
  disabled,
  onChange,
}: {
  blocks: CommentBlock[]
  links: PublicationLink[]
  disabled: boolean
  onChange: (next: CommentBlock[]) => void
}) {
  const usable = links.filter((l) => !l.missing && l.affiliateUrl.trim() !== '')
  const featured = links.filter((l) => !l.missing)

  const addText = () => {
    onChange([...blocks, { kind: 'text', value: '' }])
  }

  const addLinks = (productId: string | null) => {
    onChange([...blocks, productId ? { kind: 'links', productId } : { kind: 'links' }])
  }

  const update = (index: number, next: CommentBlock) => {
    onChange(blocks.map((b, i) => (i === index ? next : b)))
  }

  const remove = (index: number) => {
    onChange(blocks.filter((_, i) => i !== index))
  }

  return (
    <div className="flex flex-col gap-2">
      {blocks.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Belum ada blok. Pakai tombol di bawah untuk menyusun teks dan link.
        </p>
      )}

      {blocks.map((block, index) => {
        if (block.kind === 'text') {
          return (
            <div key={`text-${index}`} className="flex items-start gap-2">
              <Textarea
                value={block.value}
                disabled={disabled}
                aria-label={`Teks komentar ${index + 1}`}
                placeholder="Tulis teks bebas..."
                onChange={(e) => update(index, { kind: 'text', value: e.target.value })}
                className="min-h-16 text-sm"
              />
              {!disabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Hapus teks ${index + 1}`}
                  onClick={() => remove(index)}
                >
                  <Trash2Icon className="size-4" />
                </Button>
              )}
            </div>
          )
        }

        const targeted = block.productId
          ? featured.filter((l) => l.productId === block.productId)
          : featured
        if (targeted.length === 0) return null

        return (
          <div
            key={`links-${index}-${block.productId ?? 'all'}`}
            className="flex flex-col gap-1 rounded-lg border border-dashed bg-muted/40 p-2"
          >
            {targeted.map((link, i) => {
              const live = usable.find((l) => l.productId === link.productId)
              return (
                <div key={`${link.productId ?? i}-${i}`} className="flex flex-wrap items-center gap-2 text-sm">
                  <LockIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate font-medium">{link.productName}</span>
                  {live ? (
                    <span className="min-w-0 truncate text-muted-foreground">{live.affiliateUrl}</span>
                  ) : (
                    <span className="text-destructive">Link affiliate belum ada</span>
                  )}
                </div>
              )
            })}
          </div>
        )
      })}

      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={addText}>
            <PlusIcon className="size-4" />
            Teks
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => addLinks(null)}>
            <PlusIcon className="size-4" />
            Semua link
          </Button>
          {featured.map((link) => (
            <Button
              key={`add-${link.productId}`}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => addLinks(link.productId)}
            >
              <PlusIcon className="size-4" />
              Link {link.productName}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A starting layout for a draft that has never been arranged. */
export function defaultCommentBlocks(): CommentBlock[] {
  return [{ kind: 'text', value: '' }, { kind: 'links' }]
}
