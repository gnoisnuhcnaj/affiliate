import { describe, expect, it } from 'vitest'
import { hasWrittenText } from '@/lib/comment-blocks'
import type { CommentBlock } from '@/db/schema'

const text = (value: string): CommentBlock => ({ kind: 'text', value })
const chip = (): CommentBlock => ({ kind: 'links', productId: 'p1' })

describe('hasWrittenText', () => {
  it('is false for an empty list', () => {
    expect(hasWrittenText([])).toBe(false)
  })

  it('is false when every block is a chip', () => {
    // The case the Post gate exists for: affiliate chips alone say nothing on
    // the post, so the comment stage must stay disabled.
    expect(hasWrittenText([chip(), chip()])).toBe(false)
  })

  it('is false for whitespace-only text', () => {
    expect(hasWrittenText([text('   ')])).toBe(false)
    expect(hasWrittenText([text('\n\t')])).toBe(false)
  })

  it('is false for text that is only the caret anchor', () => {
    expect(hasWrittenText([text('')])).toBe(false)
  })

  it('is true when a text block has words', () => {
    expect(hasWrittenText([chip(), text('Cek keranjang ya'), chip()])).toBe(true)
  })

  it('is true when the words sit before any chip', () => {
    expect(hasWrittenText([text('Cek keranjang'), chip()])).toBe(true)
  })
})
