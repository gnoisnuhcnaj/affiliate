import { describe, expect, it } from 'vitest'
import {
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
  mergeTagSuggestions,
  normalizeTags,
  tagsEqual,
} from '@/lib/tags'

/**
 * The rules that decide what a stored tag list looks like.
 *
 * Every one of these runs at a write boundary (POST /api/contents, PATCH
 * /api/contents/[id]) AND on the read path, so a mistake here is not a cosmetic
 * bug: a tag that survives normalisation differently on the way in and the way
 * out shows up as a badge that changes spelling after a reload.
 */

describe('normalizeTags', () => {
  it('keeps a clean list as typed, in the operator’s order', () => {
    // Order is deliberate, not alphabetical: the picker shows badges in the
    // order they were added, and re-sorting would shuffle them under the cursor
    // every time one is removed.
    expect(normalizeTags(['promo', 'lebaran', 'skincare'])).toEqual(['promo', 'lebaran', 'skincare'])
  })

  it('trims and collapses internal whitespace', () => {
    // "Promo  Lebaran" and "Promo Lebaran" are one label to a reader; letting
    // both through would put two indistinguishable suggestions in the picker.
    expect(normalizeTags(['  promo  ', 'Promo   Lebaran'])).toEqual(['promo', 'Promo Lebaran'])
  })

  it('drops blanks and non-strings instead of failing the write', () => {
    expect(normalizeTags(['promo', '', '   ', null, 42, undefined, 'lebaran'])).toEqual(['promo', 'lebaran'])
  })

  it('dedupes case-insensitively, keeping the first spelling', () => {
    // Typing "Promo" after "promo" must not add a second badge that reads the
    // same. The first spelling wins so the operator's earlier choice is stable.
    expect(normalizeTags(['promo', 'Promo', 'PROMO'])).toEqual(['promo'])
  })

  it('caps a single tag at TAG_MAX_LENGTH by truncating', () => {
    // Truncation, not rejection: a pasted paragraph is better served by a
    // shorter tag than by an error the operator has to decipher.
    const long = 'x'.repeat(TAG_MAX_LENGTH + 20)
    const [tag] = normalizeTags([long])
    expect(tag).toHaveLength(TAG_MAX_LENGTH)
  })

  it('caps the list at TAG_MAX_COUNT', () => {
    const many = Array.from({ length: TAG_MAX_COUNT + 5 }, (_, i) => `tag-${i}`)
    expect(normalizeTags(many)).toHaveLength(TAG_MAX_COUNT)
  })

  it('parses the JSON string the multipart POST sends', () => {
    // Every multipart field is a string, so the client sends JSON.stringify().
    expect(normalizeTags('["promo","lebaran"]')).toEqual(['promo', 'lebaran'])
  })

  it('accepts a bare typed string as one tag', () => {
    // Not JSON, but it is still a value someone wrote — dropping it silently
    // would be worse than accepting it.
    expect(normalizeTags('promo')).toEqual(['promo'])
  })

  it('returns [] for junk and for an empty list', () => {
    expect(normalizeTags('')).toEqual([])
    expect(normalizeTags('   ')).toEqual([])
    expect(normalizeTags('{"not":"an array"}')).toEqual([])
    expect(normalizeTags(null)).toEqual([])
    expect(normalizeTags(undefined)).toEqual([])
    expect(normalizeTags([])).toEqual([])
  })

  it('truncating then deduping can merge two long tags into one', () => {
    // The cap runs before the dedupe key is taken, so two tags that differ only
    // past the limit collapse rather than producing a duplicate badge.
    const a = 'y'.repeat(TAG_MAX_LENGTH) + 'one'
    const b = 'y'.repeat(TAG_MAX_LENGTH) + 'two'
    expect(normalizeTags([a, b])).toEqual(['y'.repeat(TAG_MAX_LENGTH)])
  })
})

describe('mergeTagSuggestions', () => {
  it('unions every item’s tags, deduped and sorted', () => {
    const items = [{ tags: ['promo', 'lebaran'] }, { tags: ['skincare', 'Promo'] }, {}]
    expect(mergeTagSuggestions(items)).toEqual(['lebaran', 'promo', 'skincare'])
  })

  it('keeps the spelling of the FIRST item that carries it', () => {
    // Callers pass the library newest-first, so the most recent spelling wins —
    // a tag the operator just retyped differently shows as they last wrote it.
    const items = [{ tags: ['Promo'] }, { tags: ['promo'] }]
    expect(mergeTagSuggestions(items)).toEqual(['Promo'])
  })

  it('tolerates items with no tags field at all', () => {
    expect(mergeTagSuggestions([{}, { tags: ['promo'] }, {}])).toEqual(['promo'])
  })

  it('applies the same trimming as the stored value', () => {
    // If this drifted, a suggestion could be added and then stored as a
    // different string, producing a tag that never matches its own suggestion.
    expect(mergeTagSuggestions([{ tags: ['  promo  ', ''] }])).toEqual(['promo'])
  })
})

describe('tagsEqual', () => {
  it('ignores order', () => {
    expect(tagsEqual(['promo', 'lebaran'], ['lebaran', 'promo'])).toBe(true)
  })

  it('ignores case', () => {
    expect(tagsEqual(['Promo'], ['promo'])).toBe(true)
  })

  it('sees a different count as different', () => {
    expect(tagsEqual(['promo'], ['promo', 'lebaran'])).toBe(false)
  })

  it('sees a different label as different', () => {
    expect(tagsEqual(['promo'], ['promo2'])).toBe(false)
  })

  it('treats two empty lists as equal', () => {
    expect(tagsEqual([], [])).toBe(true)
  })
})
