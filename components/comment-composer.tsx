'use client'

import { useEffect, useRef } from 'react'
import type { CommentBlock } from '@/db/schema'
import {
  CARET_ANCHOR,
  chipsLostAnchors,
  commentBoxLines,
  LINK_ATTR,
  missingChipIds,
  needsFlatLineBreak,
  readBlocks,
  shouldBlockDeletion,
} from '@/lib/comment-blocks'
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
  onFocus,
}: {
  blocks: CommentBlock[]
  links: PublicationLink[]
  disabled: boolean
  onChange: (next: CommentBlock[]) => void
  /**
   * The box took the caret. Used by the save control, which only appears for the
   * field being worked on — the same reason `onBlur` reports upward.
   */
  onFocus?: () => void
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

  const requiredIds = featured.map((l) => l.productId ?? null)

  const readBack = () => {
    const box = boxRef.current
    if (!box) return

    // A chip can still be lost even with deletions blocked — a drag, a
    // selection spanning it, or a browser quirk. Restoring here is what makes
    // "cannot be deleted" true rather than merely likely.
    //
    // The same redraw covers a chip that survived but lost the caret anchor
    // beside it: `Delete` at a chip's left edge eats the anchor, and without it
    // a click on that side lands past the chip. The chip being present means
    // `missingChipIds` reports nothing, so this needs its own check.
    if (
      missingChipIds(Array.from(box.childNodes), requiredIds).length > 0 ||
      chipsLostAnchors(Array.from(box.childNodes))
    ) {
      shownRef.current = ''
      box.replaceChildren(...renderBlocks(blocks, featured))
      return
    }

    const next = readBlocks(Array.from(box.childNodes))
    // Recorded before reporting upward, so the echo coming back down is
    // recognised as ours and does not trigger a rebuild.
    shownRef.current = JSON.stringify(next)
    onChange(next)
  }

  /**
   * Refuse only the deletions that would actually remove a chip.
   *
   * `contenteditable=false` alone is not enough — Backspace right after a chip,
   * or a selection reaching across one, still deletes it. Everything else is
   * left alone: the operator must stay able to delete their own text.
   */
  const guardDeletion = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const box = boxRef.current
    if (!box) return
    if (event.key !== 'Backspace' && event.key !== 'Delete') return

    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return

    const range = selection.getRangeAt(0)
    const chips = Array.from(box.querySelectorAll<HTMLElement>(`[${LINK_ATTR}]`))
    if (chips.length === 0) return

    const isChip = (node: Node | null): boolean =>
      node?.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).hasAttribute(LINK_ATTR)

    const startNode = range.startContainer
    const collapsed = range.collapsed
    const offset = collapsed ? range.startOffset : 0
    const nodeLength = startNode.textContent?.length ?? 0

    // The neighbours are what Backspace and Delete would actually consume, so
    // they — not "some chip exists somewhere" — decide whether to block.
    const nodeBefore = collapsed ? nodeAt(box, startNode, offset - 1) : null
    const nodeAfter = collapsed ? nodeAt(box, startNode, offset) : null

    const blocked = shouldBlockDeletion({
      key: event.key,
      collapsed,
      offset,
      nodeLength,
      insideChip: isChip(startNode) || isChip(range.endContainer),
      spansChip: !collapsed && chips.some((chip) => range.intersectsNode(chip)),
      nodeBeforeIsChip: isChip(nodeBefore),
      nodeAfterIsChip: isChip(nodeAfter),
    })

    if (blocked) event.preventDefault()
  }

  /**
   * Answer Enter with a flat `<br>` rather than the browser's block split.
   *
   * Left alone, Enter wraps everything after the caret in a `<div>`, and every
   * chip below the caret stops being a direct child of the box. The flat reader
   * then cannot see them, so `readBack` redraws the box and the caret lands at
   * the very top — the operator's cursor is thrown away from where they were
   * typing. `insertLineBreak` produces the `<br>` this model expects.
   */
  const insertFlatLineBreak = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!needsFlatLineBreak(event.key)) return
    event.preventDefault()
    document.execCommand('insertLineBreak')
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
      onFocus={onFocus}
      onKeyDown={(e) => {
        guardDeletion(e)
        insertFlatLineBreak(e)
      }}
      // A pasted link or rich HTML would smuggle in nodes this model cannot
      // read back, so paste is reduced to plain text.
      onPaste={(e) => {
        e.preventDefault()
        const text = e.clipboardData.getData('text/plain')
        document.execCommand('insertText', false, text)
      }}
      /* Matches the Caption textarea: same min-h-20, rounded-lg, px-2.5, AND
         the `dark:bg-input/30` the Textarea base carries. That last one is the
         one that mattered — without it the comment surface stayed fully
         transparent in dark mode while the caption above it picked up the
         theme's faint fill, so the two stacked boxes read as different
         materials (2026-09-26). `shadow-xs` stays: it lifts the
         contenteditable off the panel, and dropping it flattens the surface. */
      className="min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 dark:bg-input/30"
      aria-disabled={disabled || undefined}
    />
  )
}

/**
 * The node a caret position sits against.
 *
 * When the caret is at the very start of a text node, the thing Backspace would
 * remove is the node BEFORE it in the box — not anything inside this node.
 * Walking the box's own child list is what finds it; `previousSibling` is not
 * reliable here because the browser splits text nodes as the operator types.
 */
function nodeAt(box: HTMLElement, current: Node, offset: number): Node | null {
  const children: Node[] = Array.from(box.childNodes)
  const index = children.indexOf(current)
  if (index === -1) {
    // The caret is inside a chip or a wrapper; fall back to the parent chain.
    let node: Node | null = current
    while (node && node.parentNode !== box) node = node.parentNode
    if (!node) return null
    const own = children.indexOf(node)
    return own > 0 ? children[own - 1]! : null
  }
  if (offset < 0) return index > 0 ? children[index - 1]! : null
  if (offset > 0) return null
  return index > 0 ? children[index - 1]! : null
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
    if (line.chip) {
      // An anchor on EACH side of the chip. A caret cannot sit inside a
      // non-editable chip, so without a text node to land in the browser picks
      // the nearest editable position — and for a click just LEFT of a chip
      // that turned out to be the far side of the chip, so the operator typed
      // and watched the text appear to the right of the link instead. The
      // leading anchor is what gives the browser somewhere to put the caret on
      // the near side. Both are stripped on read-back, so neither reaches the
      // stored comment.
      nodes.push(document.createTextNode(CARET_ANCHOR))
      nodes.push(linkChip(line))
      nodes.push(document.createTextNode(CARET_ANCHOR))
    } else {
      nodes.push(document.createTextNode(line.label))
    }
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

