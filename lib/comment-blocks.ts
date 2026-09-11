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
    if (buffer.trim() !== '') out.push({ kind: 'text', value: buffer })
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
 */
export function commentBoxLines(
  blocks: CommentBlock[],
  featured: Array<{ productId: string | null; productName: string; affiliateUrl: string }>,
): BoxLine[] {
  const out: BoxLine[] = []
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
      out.push({
        chip: true,
        productId: link.productId,
        label: `${link.productName}: ${link.affiliateUrl || 'link affiliate belum ada'}`,
      })
    }
  }
  return out
}
