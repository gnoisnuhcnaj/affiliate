/**
 * "Is this product in the TikTok cart?" — one rule, shared by every surface
 * that answers it (request 2026-09-29).
 *
 * The cart is filled days after the upload, so it is tracked PER PRODUCT:
 * a single boolean could only say "everything or nothing", which is the same
 * all-or-nothing gate the recording form used to have, and the reason it had
 * to stop blocking a save.
 *
 * The two places that read this are the /uploaded `Keranjang TikTok` column
 * (a name per product, ticked or not) and the `Belum keranjang` badge in the
 * Platform panel. They have to agree, or the badge would clear a row the
 * column still shows as owed.
 */

export interface CartStateInput {
  /** Products staff ticked off. A subset of the publication's products. */
  cartProductIds: readonly string[]
  /**
   * The older "all of them" attestation.
   *
   * Every row recorded between 2026-09-23 and 2026-09-29 carries only this
   * and has NO ticks, so it cannot be ignored: doing so would report
   * already-confirmed work as outstanding, and point the badge straight at it.
   */
  cartConfirmed: boolean | null
}

/**
 * Is THIS ONE product in the cart?
 *
 * Per product rather than per publication, because a cart is filled one item
 * at a time and the operator needs to know which name is still missing — a
 * single row-level answer can only ever say "some of them are owed".
 *
 * `cartConfirmed === true` answers true for EVERY name, not just the ticked
 * ones: it is a whole-row attestation, so applying it per product is what
 * stops a confirmed post from rendering as an empty cart.
 */
export function productIsCarted(productId: string, input: CartStateInput): boolean {
  if (input.cartConfirmed === true) return true
  return input.cartProductIds.includes(productId)
}

/**
 * Is the WHOLE cart filled? What the Platform panel's badge asks.
 *
 * Count-based rather than a list, because that row receives a product COUNT
 * and never the product list — a Content can feature a dozen products the
 * panel has no reason to show. Reusing `productIsCarted` here would mean
 * faking a list of placeholder ids, which works and reads as a trick.
 *
 * `cartConfirmed === true` still settles it alone, for the same reason it does
 * per product: those rows predate the per-product table entirely.
 */
export function cartCountIsComplete(input: {
  productCount: number
  cartProductIds: readonly string[]
  cartConfirmed: boolean | null
}): boolean {
  if (input.cartConfirmed === true) return true
  if (input.productCount === 0) return true
  // A Set, so a repeated id cannot stand in for two different products and
  // make a two-product cart read as full on one tick.
  return new Set(input.cartProductIds).size >= input.productCount
}
