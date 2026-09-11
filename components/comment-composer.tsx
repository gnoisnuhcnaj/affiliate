'use client'

import { useEffect, useRef } from 'react'
import type { CommentBlock } from '@/db/schema'
import type { PublicationLink } from '@/lib/publication-draft'

/**
 * One editable comment box with the affiliate links locked INSIDE it.
 *
 * The links render as `contenteditable=false` chips within a
 * `contenteditable=true` box, so the browser itself refuses to let a keystroke
 * delete them — the operator types around them, never over them. No shadcn or
 * ReUI primitive can do this: a `Textarea` holds plain text only, so a link
 * inside one is deletable like any other character. See the exception list in
 * CLAUDE.md.
 *
 * The DOM is the model here, not React state: the box is written once per
 * Content and read back on every keystroke. Re-rendering from state on each
 * input would move the caret to the end mid-typing.
 */

/** The marker used in the DOM to find link chips when reading the box back. */
const LINK_ATTR = 'data-affiliate-link'

export function CommentComposer({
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
  const boxRef = useRef<HTMLDivElement | null>(null)

  const featured = links.filter((l) => !l.missing)

  // Rebuild the box only when the Content changes or the link set itself does —
  // never while the operator is typing, which would reset the caret.
  const signature = JSON.stringify(blocks)
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    box.replaceChildren(...renderBlocks(blocks, featured))
    // `blocks` is read through `signature` on purpose: depending on the array
    // itself would rebuild on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, featured.length])

  const readBack = () => {
    const box = boxRef.current
    if (!box) return
    onChange(readBlocks(box))
  }

  return (
    <div
      ref={boxRef}
      contentEditable={!disabled}
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label="Teks komentar bersama"
      onInput={readBack}
      onBlur={readBack}
      // A pasted link or rich HTML would smuggle in nodes this model cannot
      // read back, so paste is reduced to plain text.
      onPaste={(e) => {
        e.preventDefault()
        const text = e.clipboardData.getData('text/plain')
        document.execCommand('insertText', false, text)
      }}
      className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      aria-disabled={disabled || undefined}
    />
  )
}

/**
 * Build the DOM for one block list.
 *
 * Text blocks become plain text nodes; link blocks become locked chips. A text
 * block is followed by a line break so the operator can keep typing after a
 * link instead of fighting a stale caret.
 */
function renderBlocks(blocks: CommentBlock[], featured: PublicationLink[]): Node[] {
  const nodes: Node[] = []
  for (const block of blocks) {
    if (block.kind === 'text') {
      if (block.value !== '') nodes.push(document.createTextNode(block.value))
      continue
    }
    const targeted = block.productId ? featured.filter((l) => l.productId === block.productId) : featured
    for (const link of targeted) {
      nodes.push(linkChip(link))
    }
  }
  return nodes
}

/** One locked link line: not editable, not deletable from inside the box. */
function linkChip(link: PublicationLink): Node {
  const wrap = document.createElement('span')
  wrap.setAttribute(LINK_ATTR, link.productId ?? '')
  wrap.contentEditable = 'false'
  wrap.className =
    'mx-0.5 inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 align-baseline text-xs text-muted-foreground select-none'
  const text = document.createTextNode(`${link.productName}: ${link.affiliateUrl || 'link affiliate belum ada'}`)
  wrap.appendChild(text)
  // A leading space keeps the caret out of the chip when typing right before it.
  return document.createRange().createContextualFragment(wrap.outerHTML + ' ')
}

/**
 * Read the box back into blocks.
 *
 * Every run of text becomes one text block; each chip becomes a link block.
 * This is what keeps links undeletable end to end: even if the DOM lost one,
 * it would be re-created from the registry on the next render.
 */
function readBlocks(box: HTMLElement): CommentBlock[] {
  const out: CommentBlock[] = []
  let buffer = ''

  const flush = () => {
    if (buffer.trim() !== '') out.push({ kind: 'text', value: buffer })
    buffer = ''
  }

  for (const node of Array.from(box.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      buffer += node.textContent ?? ''
      continue
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue
    const el = node as HTMLElement
    if (el.hasAttribute(LINK_ATTR)) {
      flush()
      const productId = el.getAttribute(LINK_ATTR)
      out.push(productId ? { kind: 'links', productId } : { kind: 'links' })
      continue
    }
    if (el.tagName === 'BR') {
      buffer += '\n'
      continue
    }
    buffer += el.textContent ?? ''
  }
  flush()
  return out
}
