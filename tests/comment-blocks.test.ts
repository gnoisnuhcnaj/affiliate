import { describe, expect, it } from 'vitest'
import {
  blocksEqual,
  CARET_ANCHOR,
  chipsLostAnchors,
  commentBoxLines,
  LINK_ATTR,
  missingChipIds,
  needsFlatLineBreak,
  NODE_ELEMENT,
  NODE_TEXT,
  readBlocks,
  shouldBlockDeletion,
} from '@/lib/comment-blocks'

/**
 * The composer's DOM contract, pinned without a browser.
 *
 * These two functions are the whole bridge between what the operator types and
 * what gets stored, so a mistake here is a comment that loses its text — or one
 * that quietly drops a link.
 */

/** Stand-in for a DOM node: only the fields the reader touches. */
function text(value: string) {
  return { nodeType: NODE_TEXT, textContent: value }
}

function chip(productId: string | null) {
  return {
    nodeType: NODE_ELEMENT,
    tagName: 'SPAN',
    textContent: 'ignored — chips are read by id, never by text',
    hasAttribute: (name: string) => name === LINK_ATTR,
    getAttribute: () => productId,
  }
}

function br() {
  return { nodeType: NODE_ELEMENT, tagName: 'BR', textContent: null }
}

describe('readBlocks', () => {
  it('reads text around a chip back in the order it appears', () => {
    const blocks = readBlocks([text('Beli di sini '), chip('p1'), text(' makasih')])

    expect(blocks).toEqual([
      { kind: 'text', value: 'Beli di sini ' },
      { kind: 'links', productId: 'p1' },
      { kind: 'text', value: ' makasih' },
    ])
  })

  it('reads a chip by its id, never by its text', () => {
    // A chip whose visible text was tampered with still points at the same
    // product: the stored block carries only a reference.
    const blocks = readBlocks([chip('p1')])
    expect(blocks).toEqual([{ kind: 'links', productId: 'p1' }])
    expect(JSON.stringify(blocks)).not.toContain('shopee')
  })

  it('treats an empty marker as a link block for every product', () => {
    expect(readBlocks([chip('')])).toEqual([{ kind: 'links' }])
    expect(readBlocks([chip(null)])).toEqual([{ kind: 'links' }])
  })

  it('keeps a line break as part of the surrounding text', () => {
    const blocks = readBlocks([text('satu'), br(), text('dua')])
    expect(blocks).toEqual([{ kind: 'text', value: 'satu\ndua' }])
  })

  it('drops a text run that is only whitespace', () => {
    expect(readBlocks([text('   ')])).toEqual([])
  })

  it('strips the caret anchor so it never reaches the stored comment', () => {
    // The anchor exists only so a caret can sit beside a chip. Left in, it would
    // ship as an invisible character in the published comment.
    const blocks = readBlocks([chip('p1'), text(CARET_ANCHOR), text('setelah chip')])
    expect(blocks).toEqual([
      { kind: 'links', productId: 'p1' },
      { kind: 'text', value: 'setelah chip' },
    ])
    expect(JSON.stringify(blocks)).not.toContain(CARET_ANCHOR)
  })

  it('keeps text the operator typed around the anchor', () => {
    const blocks = readBlocks([text('sebelum'), text(CARET_ANCHOR), chip('p1')])
    expect(blocks[0]).toEqual({ kind: 'text', value: 'sebelum' })
  })
})

describe('needsFlatLineBreak', () => {
  it('re-routes Enter, which the browser would answer with a block wrapper', () => {
    // In a contenteditable, Enter wraps everything after the caret in a <div>.
    // Every chip below the caret then stops being a direct child of the box,
    // and the flat reader cannot see it — so the box is redrawn and the caret
    // jumps to the top. Inserting a flat <br> instead keeps the shape.
    expect(needsFlatLineBreak('Enter')).toBe(true)
  })

  it('leaves every other key to the browser', () => {
    expect(needsFlatLineBreak('a')).toBe(false)
    expect(needsFlatLineBreak('Backspace')).toBe(false)
    expect(needsFlatLineBreak('ArrowDown')).toBe(false)
  })
})

/**
 * Only the chip is protected — the operator's own text must stay deletable.
 *
 * An earlier version asked "is there a chip anywhere after the caret?", which
 * blocked backspace on every character of text that happened to sit before a
 * link. Since most of a comment sits before a link, ordinary text became
 * impossible to delete. These cases pin the narrower rule.
 */
describe('shouldBlockDeletion', () => {
  const base = {
    key: 'Backspace',
    collapsed: true,
    offset: 3,
    nodeLength: 10,
    insideChip: false,
    spansChip: false,
    nodeBeforeIsChip: false,
    nodeAfterIsChip: false,
  }

  it('lets ordinary text be deleted', () => {
    // The common case: typing away mid-text, possibly with links further along.
    expect(shouldBlockDeletion({ ...base })).toBe(false)
  })

  it('lets text be deleted even when a chip follows later in the box', () => {
    expect(shouldBlockDeletion({ ...base, offset: 1, nodeLength: 5 })).toBe(false)
  })

  it('blocks Backspace only when the caret sits at the start, right after a chip', () => {
    expect(shouldBlockDeletion({ ...base, offset: 0, nodeBeforeIsChip: true })).toBe(true)
  })

  it('does not block Backspace at the start when no chip precedes it', () => {
    expect(shouldBlockDeletion({ ...base, offset: 0, nodeBeforeIsChip: false })).toBe(false)
  })

  it('blocks Delete only when the caret sits at the end, right before a chip', () => {
    expect(
      shouldBlockDeletion({ ...base, key: 'Delete', offset: 10, nodeLength: 10, nodeAfterIsChip: true }),
    ).toBe(true)
    expect(
      shouldBlockDeletion({ ...base, key: 'Delete', offset: 4, nodeLength: 10, nodeAfterIsChip: true }),
    ).toBe(false)
  })

  it('blocks any deletion whose selection reaches over a chip', () => {
    expect(shouldBlockDeletion({ ...base, collapsed: false, spansChip: true })).toBe(true)
  })

  it('blocks deletion from inside a chip', () => {
    expect(shouldBlockDeletion({ ...base, insideChip: true })).toBe(true)
  })

  it('ignores every other key', () => {
    expect(shouldBlockDeletion({ ...base, key: 'a' })).toBe(false)
    expect(shouldBlockDeletion({ ...base, key: 'ArrowLeft' })).toBe(false)
  })
})

describe('missingChipIds', () => {
  it('reports nothing when every required chip is present', () => {
    expect(missingChipIds([text('a'), chip('p1'), chip('p2')], ['p1', 'p2'])).toEqual([])
  })

  it('reports the chip that went missing', () => {
    // This is the safety net behind "links cannot be deleted": even if a browser
    // lets one through, the box is rebuilt instead of saved without it.
    expect(missingChipIds([text('a'), chip('p1')], ['p1', 'p2'])).toEqual(['p2'])
  })

  it('reports every chip when the box was wiped', () => {
    expect(missingChipIds([text('a')], ['p1', 'p2'])).toEqual(['p1', 'p2'])
  })
})

describe('commentBoxLines', () => {
  const featured = [
    { productId: 'p1', productName: 'Serum Glowing', affiliateUrl: 'https://aff.shopee/serum' },
    { productId: 'p2', productName: 'Vitamin C', affiliateUrl: 'https://aff.shopee/vitc' },
  ]

  it('marks text lines editable and link lines as chips', () => {
    const lines = commentBoxLines(
      [{ kind: 'text', value: 'promo' }, { kind: 'links' }],
      featured,
    )
    expect(lines[0]?.chip).toBe(false)
    expect(lines.slice(1).every((l) => l.chip)).toBe(true)
  })

  it('gives each product its own line so chips never drift into a sentence', () => {
    const lines = commentBoxLines([{ kind: 'links' }], featured)
    expect(lines.map((l) => l.label)).toEqual([
      'Serum Glowing: https://aff.shopee/serum',
      'Vitamin C: https://aff.shopee/vitc',
    ])
  })

  it('renders the named product in the position its block asked for', () => {
    const lines = commentBoxLines([{ kind: 'links', productId: 'p2' }], featured)
    expect(lines[0]?.label).toContain('Vitamin C')
  })

  it('still renders every other product after a targeted block', () => {
    // A block names ONE product to place it; it does not remove the rest.
    // `composeCommentBlocks` appends the products no block named, so rendering
    // fewer chips here than the comment will carry is what let the box hold
    // one chip while the draft required two — and the missing-chip guard then
    // rejected every keystroke, so the comment could not be edited at all.
    const lines = commentBoxLines([{ kind: 'links', productId: 'p2' }], featured)
    expect(lines.map((l) => l.label)).toEqual([
      'Vitamin C: https://aff.shopee/vitc',
      'Serum Glowing: https://aff.shopee/serum',
    ])
  })

  it('renders a product exactly once when several blocks name it', () => {
    // Two blocks pointing at the same product must not draw two chips for it:
    // `missingChipIds` is satisfied by either, but the operator would see the
    // link twice and the comment would read as a duplicate.
    const lines = commentBoxLines(
      [{ kind: 'links', productId: 'p1' }, { kind: 'links', productId: 'p1' }],
      featured,
    )
    expect(lines.map((l) => l.label)).toEqual([
      'Serum Glowing: https://aff.shopee/serum',
      'Vitamin C: https://aff.shopee/vitc',
    ])
  })

  it('gives every featured product a chip when no block names one', () => {
    // The contract the composer's missing-chip guard reads: the box must be
    // able to hold one chip per product the comment will carry.
    const lines = commentBoxLines([{ kind: 'links' }], featured)
    expect(lines.filter((l) => l.chip)).toHaveLength(featured.length)
  })

  it('says so when a product has no affiliate link yet', () => {
    const lines = commentBoxLines(
      [{ kind: 'links' }],
      [{ productId: 'p1', productName: 'Tanpa Link', affiliateUrl: '' }],
    )
    expect(lines[0]?.label).toContain('belum ada')
  })
})

describe('chipsLostAnchors', () => {
  /** A chip with a caret anchor on each side, the way the box renders it. */
  function anchoredChip(productId: string) {
    return [text(CARET_ANCHOR), chip(productId), text(CARET_ANCHOR)]
  }

  it('reports nothing when every chip still has both anchors', () => {
    expect(chipsLostAnchors(anchoredChip('p1'))).toBe(false)
  })

  it('reports a chip whose leading anchor was deleted', () => {
    // Delete at the left edge of a chip eats the anchor, not the chip — and
    // without the anchor the browser has nowhere to put a caret on that side,
    // so a click there lands AFTER the chip and the text appears on the wrong
    // side. The chip itself is still present, so `missingChipIds` sees nothing.
    expect(chipsLostAnchors([chip('p1'), text(CARET_ANCHOR)])).toBe(true)
  })

  it('reports a chip whose trailing anchor was deleted', () => {
    expect(chipsLostAnchors([text(CARET_ANCHOR), chip('p1')])).toBe(true)
  })

  it('ignores text and breaks around an anchored chip', () => {
    expect(
      chipsLostAnchors([text('halo'), br(), ...anchoredChip('p1'), br(), text('dadah')]),
    ).toBe(false)
  })

  it('reports nothing for a box with no chips at all', () => {
    expect(chipsLostAnchors([text('cuma teks')])).toBe(false)
  })
})

/**
 * The editor leans on this to decide whether the server echoed back exactly what
 * was just saved. Getting it wrong in one direction shows "Tersimpan" over
 * unsaved text; in the other it discards a draft the operator was still writing.
 */
describe('blocksEqual', () => {
  it('treats freshly parsed copies of the same list as equal', () => {
    const editor = [
      { kind: 'text' as const, value: 'promo hari ini' },
      { kind: 'links' as const, productId: 'p1' },
    ]
    // A different array holding the same values — what jsonb hands back.
    const echoed = [
      { kind: 'text' as const, value: 'promo hari ini' },
      { kind: 'links' as const, productId: 'p1' },
    ]

    expect(blocksEqual(editor, echoed)).toBe(true)
  })

  it('normalises an absent productId against an explicit null', () => {
    expect(blocksEqual([{ kind: 'links' }], [{ kind: 'links', productId: null }])).toBe(true)
  })

  it('reports a difference when text was typed while saving', () => {
    const saved = [{ kind: 'text' as const, value: 'promo' }]
    const typedMore = [{ kind: 'text' as const, value: 'promo hari ini' }]

    expect(blocksEqual(saved, typedMore)).toBe(false)
  })

  it('reports a difference when a block was added or removed', () => {
    expect(blocksEqual([{ kind: 'text', value: 'a' }], [])).toBe(false)
  })

  it('reports a difference when the target product changed', () => {
    expect(
      blocksEqual([{ kind: 'links', productId: 'p1' }], [{ kind: 'links', productId: 'p2' }]),
    ).toBe(false)
  })

  it('reports a difference when the block order changed', () => {
    const a = [{ kind: 'text' as const, value: 'x' }, { kind: 'links' as const }]
    const b = [{ kind: 'links' as const }, { kind: 'text' as const, value: 'x' }]

    expect(blocksEqual(a, b)).toBe(false)
  })
})
