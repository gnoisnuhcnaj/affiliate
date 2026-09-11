'use client'

import { useEffect, useRef } from 'react'
import type { CommentBlock } from '@/db/schema'
import { commentBoxLines, LINK_ATTR, readBlocks } from '@/lib/comment-blocks'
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
  // What the box currently shows, as the blocks we last read out of it. Used to
  // tell our own echo apart from a real outside change.
  const shownRef = useRef<string>('')

  const featured = links.filter((l) => !l.missing)

  const signature = JSON.stringify(blocks)
  const linkSignature = featured.map((l) => l.productId ?? '').join('|')

  // Rebuild only for a change that did NOT come from this box — another Content
  // being selected, or the link set changing underneath.
  //
  // Rebuilding on our own read-back is what made typing come out backwards:
  // every keystroke replaced the box's children, which sends the caret back to
  // the start, so the next character lands in front of the previous one.
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    if (signature === shownRef.current) return
    shownRef.current = signature
    box.replaceChildren(...renderBlocks(blocks, featured))
    // Compared through the signatures, not the arrays, because a new array with
    // the same contents arrives on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, linkSignature])

  const readBack = () => {
    const box = boxRef.current
    if (!box) return
    const next = readBlocks(Array.from(box.childNodes))
    // Recorded before reporting upward, so the echo coming back down is
    // recognised as ours and does not trigger a rebuild.
    shownRef.current = JSON.stringify(next)
    onChange(next)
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
 * Text runs and locked chips come from `commentBoxLines`, and each line after
 * the first is preceded by a break so chips read as their own lines instead of
 * drifting into the sentence — the drift was what made spacing look like it
 * jumped while typing.
 */
function renderBlocks(blocks: CommentBlock[], featured: PublicationLink[]): Node[] {
  const nodes: Node[] = []
  let first = true
  for (const line of commentBoxLines(blocks, featured)) {
    if (!first) nodes.push(document.createElement('br'))
    nodes.push(line.chip ? linkChip(line) : document.createTextNode(line.label))
    first = false
  }
  return nodes
}

/**
 * One locked link line: not editable, not deletable from inside the box.
 *
 * No trailing space is appended — that space used to travel with the chip and
 * made the text appear to jump sideways while typing.
 */
function linkChip(line: { productId: string | null; label: string }): HTMLElement {
  const wrap = document.createElement('span')
  wrap.setAttribute(LINK_ATTR, line.productId ?? '')
  wrap.contentEditable = 'false'
  wrap.className =
    'inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 align-baseline text-xs text-muted-foreground select-none'
  wrap.textContent = line.label
  return wrap
}

