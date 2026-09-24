import type { CommentBlock } from '@/db/schema'

/**
 * The DOM contract of the comment composer.
 *
 * The composer renders affiliate links as `contenteditable=false` chips inside a
 * `contenteditable=true` box, and reads the box back into blocks on every
 * keystroke. This module holds both halves of that translation as pure
 * functions, because no test in this repo can render a component (vitest runs
 * in `node`, with no jsdom).
 */

/** The marker the composer stamps on each locked link chip. */
export const LINK_ATTR = 'data-affiliate-link'

/** The shape of a DOM node this module needs — all it ever reads. */
export interface ReadableNode {
  nodeType: number
  textContent?: string | null
  tagName?: string
  getAttribute?(name: string): string | null
  hasAttribute?(name: string): boolean
}

export const NODE_TEXT = 3
export const NODE_ELEMENT = 1

/**
 * A zero-width space placed right after each chip.
 *
 * A caret cannot land in an empty text node, so without this the operator could
 * not click to the right of a chip and start typing again — the chip was the
 * last thing in the box with nowhere to put the cursor. It is stripped again
 * when the box is read back, so it never reaches the stored comment.
 */
export const CARET_ANCHOR = '​'

/**
 * Read a comment box back into blocks.
 *
 * Each run of text becomes one text block; each chip becomes a link block that
 * references a product by id. A chip never carries a URL — the registry holds
 * those — so nothing read back here can rewrite where a link points.
 */
export function readBlocks(nodes: readonly ReadableNode[]): CommentBlock[] {
  const out: CommentBlock[] = []
  let buffer = ''

  const flush = () => {
    // The caret anchor is a rendering device, not text anyone typed, so it is
    // removed before the value is stored.
    const value = (buffer ?? '').split(CARET_ANCHOR).join('')
    if (value.trim() !== '') out.push({ kind: 'text', value })
    buffer = ''
  }

  for (const node of nodes) {
    if (node.nodeType === NODE_TEXT) {
      buffer += node.textContent ?? ''
      continue
    }
    if (node.nodeType !== NODE_ELEMENT) continue
    if (node.hasAttribute?.(LINK_ATTR)) {
      flush()
      const productId = node.getAttribute?.(LINK_ATTR) ?? null
      // An empty marker means "every link", which is what the composer writes
      // for a product with no stable id.
      out.push(productId ? { kind: 'links', productId } : { kind: 'links' })
      continue
    }
    if (node.tagName === 'BR') {
      buffer += '\n'
      continue
    }
    buffer += node.textContent ?? ''
  }
  flush()
  return out
}

/**
 * Whether Enter must be re-routed to a flat line break.
 *
 * A contenteditable answers Enter by splitting its content into BLOCKS — it
 * wraps everything after the caret in a `<div>`. The comment box is a FLAT
 * list, though: a chip is only readable while it is a direct child of the box,
 * so the moment a chip below the caret ends up inside that wrapper it looks
 * lost, the box is redrawn, and the caret jumps to the top. The operator sees
 * Enter throw the cursor away from where they were typing.
 *
 * The fix is to insert a `<br>` instead of letting the browser split blocks,
 * which keeps every chip a direct child. Expressed as a plain predicate so the
 * rule is testable without a browser; the component does the `execCommand`.
 */
export function needsFlatLineBreak(key: string): boolean {
  return key === 'Enter'
}

/**
 * Whether a deletion must be refused because it would remove a chip.
 *
 * The test is deliberately narrow: only a chip AT the caret is protected. Asking
 * instead "is there a chip anywhere after the caret?" blocks backspace on every
 * character of text that happens to sit before a link — which is most of a
 * comment — and makes ordinary text impossible to delete.
 *
 * Expressed as plain data so the rule can be tested without a browser.
 */
export interface DeletionContext {
  key: string
  collapsed: boolean
  /** Caret offset inside its node; only meaningful when collapsed. */
  offset: number
  /** Length of the node holding the caret. */
  nodeLength: number
  /** The caret (or either end of the selection) is inside a chip. */
  insideChip: boolean
  /** A non-collapsed selection reaches over a chip. */
  spansChip: boolean
  /** For Backspace: the node immediately before the caret is a chip. */
  nodeBeforeIsChip: boolean
  /** For Delete: the node immediately after the caret is a chip. */
  nodeAfterIsChip: boolean
}

export function shouldBlockDeletion(ctx: DeletionContext): boolean {
  if (ctx.key !== 'Backspace' && ctx.key !== 'Delete') return false
  if (ctx.insideChip || ctx.spansChip) return true

  // A collapsed caret only endangers the chip it is directly touching — at the
  // very start of the node after it (Backspace) or the very end of the node
  // before it (Delete).
  if (!ctx.collapsed) return false
  if (ctx.key === 'Backspace') return ctx.offset === 0 && ctx.nodeBeforeIsChip
  return ctx.offset >= ctx.nodeLength && ctx.nodeAfterIsChip
}

/**
 * The chips a box must always contain, keyed by product id.
 *
 * Used after every edit: if a chip has gone missing — deleted, or overwritten by
 * a paste — the box is rebuilt rather than allowed to save a comment that has
 * silently lost a link.
 */
export function missingChipIds(
  nodes: readonly ReadableNode[],
  required: readonly (string | null)[],
): string[] {
  const present = new Set<string>()
  for (const node of nodes) {
    if (node.nodeType !== NODE_ELEMENT) continue
    if (!node.hasAttribute?.(LINK_ATTR)) continue
    present.add(node.getAttribute?.(LINK_ATTR) ?? '')
  }
  return required.filter((id) => !present.has(id ?? '')).map((id) => id ?? '')
}

export function hasChip(nodes: readonly ReadableNode[], linkAttr: string): boolean {
  return nodes.some((n) => n.nodeType === NODE_ELEMENT && n.hasAttribute?.(linkAttr) === true)
}

/** Whether a node is the zero-width caret anchor rather than content. */
function isAnchor(node: ReadableNode | undefined): boolean {
  return node?.nodeType === NODE_TEXT && (node.textContent ?? '').includes(CARET_ANCHOR)
}

/**
 * Whether any chip has lost a caret anchor beside it.
 *
 * The anchors are what let the browser place a caret on either side of a chip:
 * without one on a given side, a click there lands on the far side of the chip
 * instead, and the operator's typing appears in the wrong place. `Delete` at a
 * chip's left edge eats the anchor rather than the chip, so the damage is
 * invisible to `missingChipIds` — this is the check that catches it.
 *
 * Matched with `includes`, not equality: the browser merges the anchor into
 * whatever text node the operator types in, so "OK" and the anchor arrive as
 * one node. Equality would call that a lost anchor and redraw the box on every
 * keystroke, which is the bug that made typing come out backwards.
 *
 * Reported as a plain boolean because the repair is always the same: redraw the
 * box from the blocks, which restores both anchors.
 */
export function chipsLostAnchors(nodes: readonly ReadableNode[]): boolean {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!
    if (node.nodeType !== NODE_ELEMENT || !node.hasAttribute?.(LINK_ATTR)) continue
    if (!isAnchor(nodes[i - 1]) || !isAnchor(nodes[i + 1])) return true
  }
  return false
}

/**
 * Whether two comment-block lists say the same thing.
 *
 * Compared by VALUE, because a stored list round-trips through jsonb: the
 * database hands back a freshly parsed array every time, so `===` between the
 * editor's copy and the stored copy is false even when every block is identical.
 * The editor uses this to tell "the server echoed back what I just saved" from
 * "the server has different content", and to tell "the draft still matches what
 * was saved" from "the operator typed something new while the save was in
 * flight" — both would be answered wrongly by reference comparison.
 *
 * `productId` is normalised with `?? null`: the wire form drops an empty id
 * (`{ kind: 'links' }`), while a chip may still carry `productId: null`.
 */
export function blocksEqual(a: CommentBlock[], b: CommentBlock[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((block, index) => {
    const other = b[index]
    if (!other || other.kind !== block.kind) return false
    if (block.kind === 'text') {
      return other.kind === 'text' && other.value === block.value
    }
    return other.kind === 'links' && (other.productId ?? null) === (block.productId ?? null)
  })
}

/** What a comment box should show, in render order. */
export interface BoxLine {
  /** True for a locked link chip, false for plain editable text. */
  chip: boolean
  productId: string | null
  label: string
}

/**
 * Describe what the box should render, as plain data.
 *
 * Kept separate from the DOM so the ordering rules — one link per line, never a
 * trailing space — can be tested without a browser.
 *
 * A links block NAMES one product to place it, and does not remove the rest:
 * every featured product ends up in the box, each exactly once, with the named
 * ones in the position their block asked for. That mirrors
 * `composeCommentBlocks`, which appends the products no block named — the two
 * must agree, because the composer reads the box back and refuses any edit that
 * would leave a chip missing. When they disagreed, a draft naming one of two
 * products rendered one chip, the guard saw the other as lost on every
 * keystroke, and the comment could not be edited at all.
 */
export function commentBoxLines(
  blocks: CommentBlock[],
  featured: Array<{ productId: string | null; productName: string; affiliateUrl: string }>,
): BoxLine[] {
  const out: BoxLine[] = []
  // Products already drawn, so a second block naming the same one does not
  // duplicate its chip — and so the leftovers appended below are exactly the
  // ones no block has placed yet.
  const drawn = new Set<string | null>()
  const chipLine = (link: (typeof featured)[number]): BoxLine => ({
    chip: true,
    productId: link.productId,
    label: `${link.productName}: ${link.affiliateUrl || 'link affiliate belum ada'}`,
  })

  for (const block of blocks) {
    if (block.kind === 'text') {
      if (block.value.trim() !== '') {
        out.push({ chip: false, productId: null, label: block.value })
      }
      continue
    }
    const targeted = block.productId
      ? featured.filter((l) => l.productId === block.productId)
      : featured
    for (const link of targeted) {
      if (drawn.has(link.productId)) continue
      drawn.add(link.productId)
      out.push(chipLine(link))
    }
  }

  // The links are mandatory, so a product no block named is still drawn rather
  // than dropped — the same guarantee `composeCommentBlocks` makes when it
  // appends them.
  for (const link of featured) {
    if (drawn.has(link.productId)) continue
    drawn.add(link.productId)
    out.push(chipLine(link))
  }
  return out
}

/**
 * Does this comment carry any words the operator actually wrote?
 *
 * NOT "is it non-empty". The comment body is a list of blocks: `text` blocks
 * are the operator's words, `links` blocks are the affiliate chips the composer
 * inserted for them. A comment made of nothing but chips carries no writing, so
 * it says nothing on the post — which is why the Post buttons stay disabled for
 * one (request 2026-09-24).
 *
 * Whitespace does not count: a single space typed between two chips reads as a
 * text block here, and a comment that is only that is still empty to a reader.
 * `CARET_ANCHOR` is stripped the same way — it is a caret aid, never content.
 */
export function hasWrittenText(blocks: readonly CommentBlock[]): boolean {
  return blocks.some((block) => {
    if (block.kind !== 'text') return false
    return block.value.replaceAll(CARET_ANCHOR, '').trim().length > 0
  })
}
