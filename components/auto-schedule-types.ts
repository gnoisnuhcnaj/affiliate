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
