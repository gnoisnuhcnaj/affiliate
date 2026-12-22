import type { PublicationView } from '@/lib/publication-draft'

/**
 * Shapes shared by the Auto Schedule panes.
 *
 * Mirrors what the server sends; the shaping rules are tested in
 * `lib/workspace-rows.ts`, so this file only names what arrives.
 */

/**
 * One platform a Content is already out on.
 *
 * Carries the identity and the date, not just the platform name, so a finished
 * platform reads exactly like a finished queue row — "posted, by this account,
 * on this day". A bare name left those rows blank while the TikTok row above
 * them named its account, which read as work that had vanished rather than
 * completed.
 */
export interface PublishedUploadView {
  platform: string
  accountUsername: string | null
  accountArchived: boolean
  /** ISO date, day precision — an Unggahan records the day, not a time. */
  uploadedAt: string
  linkUpload: string
}

export interface BacklogEntry {
  contentId: string
  contentCode: string | null
  /**
   * The handle this Content posts as (2026-09-26) — the Akun the dialog
   * records the publication against.
   *
   * Sent from the row rather than asked for: the Account field above already
   * chose it, and a second picker for the same identity was a second place to
   * disagree with the first. Null when no handle is set yet, in which case the
   * dialog cannot record anything and says so rather than offering a choice
   * that would not stick.
   */
  accountUsername: string | null
  /**
   * Products whose cart must be ticked off, one per featured product (request
   * 2026-09-23). Empty for a Content with no registry-linked products — the
   * cart section hides then, and the unggahan is recorded without an
   * attestation rather than a lie of "all confirmed" over an empty list.
   */
  products: Array<{ id: string; name: string }>
}

/**
 * A Content's TikTok publication — its SOURCE.
 *
 * Auto Schedule copies FROM TikTok, so this publication never becomes a queue
 * row. The right pane reads it only to show TikTok's single step with the date
 * the Content actually went out there.
 */
export interface SourceUpload {
  linkUpload: string
  /** ISO date, day precision — an Unggahan records the day, not a time. */
  uploadedAt: string
  /**
   * The Akun this Content went out from on TikTok — the SOURCE identity every
   * target platform is matched against.
   *
   * Null only when no account resolves at all; the panel then shows the date
   * alone rather than claiming an identity it cannot name.
   */
  accountUsername: string | null
  /**
   * That Akun is archived — retired, not gone.
   *
   * It still HAS a name, and the name is still shown: "Arsip Akun" hides an
   * account from the default registry view, it does not erase it (CONTEXT.md).
   * What changes is that nothing may be posted through it any more, so the row
   * reports `Archived` and its Post button is disabled.
   */
  accountArchived: boolean
  /**
   * The Unggahan's own id — the PATCH target when the cart is edited from
   * this panel (2026-09-30).
   *
   * Carried because every other field here is display-only; without an id the
   * panel can show that a cart is owed but has nothing to write the ticks to.
   */
  id: string
  /**
   * Whether staff ever attested the whole cart on this publication — the
   * all-or-nothing proof rows recorded before the per-product table existed
   * carry (2026-09-23). Kept, because dropping it would report confirmed work
   * as outstanding.
   */
  cartConfirmed: boolean | null
  /**
   * Products confirmed in the TikTok cart — a subset of what the post markets.
   *
   * A COUNT is carried alongside `productCount` rather than the product list
   * itself: the row only ever needs to know whether the cart is FULL, and a
   * Content can feature a dozen products it never shows in this panel.
   */
  cartProductIds: string[]
  /**
   * How many products the publication markets — the denominator the "is the
   * cart full?" question needs. The row does not receive the product list
   * anywhere, so without this a Content with two products and one tick would be
   * indistinguishable from one with a single product ticked.
   */
  productCount: number
  /**
   * The marketed products themselves, id and name (2026-09-30).
   *
   * The cart is now EDITED from this panel, and a checkbox needs a label. The
   * ids alone could drive the badge and the tick state, but a list of unnamed
   * checkboxes is not a form. `inCart` rides along so the dialog opens showing
   * what is already ticked rather than blank.
   */
  products: Array<{ id: string; name: string; inCart: boolean }>
}

/**
 * What a save attempt actually did.
 *
 * Three cases, because the editor answers them differently: `saved` is the only
 * one that may claim "Tersimpan"; `failed` leaves the draft dirty for another
 * try; `conflict` means someone else saved first, so the draft is kept and the
 * operator is asked, in a standing notice, whether to overwrite.
 */
export type SaveOutcome = 'saved' | 'failed' | 'conflict'

export type TikTokCartReadinessStatus = 'unreviewed' | 'not_ready' | 'ready'

export interface PublicationDetailView extends PublicationView {
  /** Cart readiness of the Content's active TikTok account, when resolved. */
  tiktokCartStatus?: TikTokCartReadinessStatus | null
}
