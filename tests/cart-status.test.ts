import { describe, expect, it } from 'vitest'
import { cartCountIsComplete, productIsCarted } from '@/lib/cart-status'
import { cartTicksAreOwnProducts } from '@/lib/api-unggahan'

/**
 * The rule behind the /uploaded `Keranjang TikTok` column and the
 * `Belum keranjang` badge. Two surfaces, one function — so these tests are
 * as much about them agreeing as about the parts.
 */
describe('productIsCarted', () => {
  it('reports a ticked product as carted', () => {
    expect(productIsCarted('a', { cartProductIds: ['a'], cartConfirmed: null })).toBe(true)
  })

  it('reports an unticked product as not carted', () => {
    expect(productIsCarted('b', { cartProductIds: ['a'], cartConfirmed: null })).toBe(false)
  })

  it('reports an untouched product as not carted — a fresh upload owes its cart', () => {
    expect(productIsCarted('a', { cartProductIds: [], cartConfirmed: null })).toBe(false)
  })

  /**
   * The mixed case, and the reason the rule is per product: a post with two
   * products and one ticked has to show BOTH states at once.
   */
  it('splits a half-filled cart into the two states it actually is', () => {
    const cart = { cartProductIds: ['a'], cartConfirmed: null }
    expect(productIsCarted('a', cart)).toBe(true)
    expect(productIsCarted('b', cart)).toBe(false)
  })

  /**
   * The older attestation covers the whole row, so it must answer true for
   * every name — otherwise a post confirmed before 2026-09-29 (which has no
   * ticks at all) would render as an empty cart.
   */
  it('applies the all-or-nothing attestation to every product', () => {
    const cart = { cartProductIds: [], cartConfirmed: true }
    expect(productIsCarted('a', cart)).toBe(true)
    expect(productIsCarted('b', cart)).toBe(true)
  })

  it('does not treat an explicit false as an attestation', () => {
    expect(productIsCarted('a', { cartProductIds: [], cartConfirmed: false })).toBe(false)
  })
})

/** What the Platform panel's badge asks, from a count rather than a list. */
describe('cartCountIsComplete', () => {
  it('agrees that a fully ticked cart is complete', () => {
    expect(
      cartCountIsComplete({ productCount: 2, cartProductIds: ['a', 'b'], cartConfirmed: null }),
    ).toBe(true)
  })

  it('agrees that a partial fill is incomplete', () => {
    expect(
      cartCountIsComplete({ productCount: 2, cartProductIds: ['a'], cartConfirmed: null }),
    ).toBe(false)
  })

  it('agrees that an untouched cart is incomplete', () => {
    expect(
      cartCountIsComplete({ productCount: 1, cartProductIds: [], cartConfirmed: null }),
    ).toBe(false)
  })

  it('honours the older attestation, which has no ticks to compare', () => {
    expect(
      cartCountIsComplete({ productCount: 2, cartProductIds: [], cartConfirmed: true }),
    ).toBe(true)
  })

  it('treats zero products as complete — nothing can be owed', () => {
    expect(
      cartCountIsComplete({ productCount: 0, cartProductIds: [], cartConfirmed: null }),
    ).toBe(true)
  })

  /**
   * The two functions must never disagree. These are the two inputs where a
   * naive count comparison would diverge from the per-product answer.
   */
  it('agrees with productIsCarted on a full cart', () => {
    const cart = { cartProductIds: ['a', 'b'], cartConfirmed: null }
    const all = ['a', 'b'].every((id) => productIsCarted(id, cart))
    expect(all).toBe(cartCountIsComplete({ productCount: 2, ...cart }))
  })

  it('does not count one repeated id as two ticks', () => {
    // The write path de-dupes, but a count read with `>=` must not be
    // satisfiable by repeating one id — a stale row could otherwise read as a
    // full two-product cart.
    expect(
      cartCountIsComplete({ productCount: 2, cartProductIds: ['a', 'a'], cartConfirmed: null }),
    ).toBe(false)
  })
})

/**
 * The guard that keeps the cart a SUBSET of what the post markets. Without it,
 * `cartProductIds` is a second, unguarded way to attach any registry product
 * to any publication — and one that skips the TikTok brand-lock the picker
 * enforces.
 */
describe('cartTicksAreOwnProducts', () => {
  it('accepts a subset of the publication products', () => {
    expect(cartTicksAreOwnProducts(['a'], ['a', 'b'])).toBe(true)
  })

  it('accepts an empty list — "none of them ticked" is a real answer', () => {
    expect(cartTicksAreOwnProducts([], ['a', 'b'])).toBe(true)
  })

  it('rejects a product the publication does not market', () => {
    expect(cartTicksAreOwnProducts(['z'], ['a', 'b'])).toBe(false)
  })

  it('rejects a mix of own and foreign products', () => {
    expect(cartTicksAreOwnProducts(['a', 'z'], ['a', 'b'])).toBe(false)
  })

  it('rejects any tick on a publication with no products', () => {
    expect(cartTicksAreOwnProducts(['a'], [])).toBe(false)
  })
})
