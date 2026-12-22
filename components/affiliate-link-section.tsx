'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toAccountOptions, type PickerAccountOption } from '@/lib/account-options'
import { AFFILIATE_PLATFORMS, type AffiliatePlatform } from '@/db/schema'
import { affiliateLinkLabel, affiliatePlatformName } from '@/lib/affiliate-labels'
import { affiliateLinkWarningMessage, classifyAffiliateLink, platformLinkError } from '@/lib/products'
import { canEditAffiliateLinks, hasPagePermission } from '@/lib/pages'
import { useTouchedField } from '@/hooks/use-touched-field'
import { useCurrentUser } from '@/hooks/use-current-user'

// Platform display name comes from lib/affiliate-labels so every screen
// spells it the same way.
const platformName = affiliatePlatformName

interface AffiliateLinkRow {
  platform: string
  link: string
  accountId: string
  accountName: string
}

/**
 * Per-platform affiliate links of one product. One active link per platform:
 * saving overwrites the existing row (no history), deleting falls back to the
 * product's direct catalog link.
 */
export function AffiliateLinkSection({ productId }: { productId: string }) {
  const router = useRouter()
  const [links, setLinks] = useState<AffiliateLinkRow[] | null>(null)
  const [accounts, setAccounts] = useState<PickerAccountOption[]>([])
  const [editingPlatform, setEditingPlatform] = useState<AffiliatePlatform | null>(null)
  const [linkDraft, setLinkDraft] = useState('')
  const [accountDraft, setAccountDraft] = useState<string | null>(null)
  const [attempted, setAttempted] = useState(false)
  /**
   * Visibility gate for the ONE message this editor shows.
   *
   * It covers both controls ("Isi link dan pilih akun"), so it is a single
   * field rather than one per control — a per-field pair would ask for each on
   * its own, which is not what this editor asks. The hook still owns WHEN the
   * message may appear: the link has a typing phase and speaks on blur.
   *
   * The Select deliberately does NOT mark the gate, though the hook offers
   * `markTouched` for exactly its shape. That advice is right for a Select whose
   * pick is the LAST thing a row needs — there, the pick is the completion. It
   * is wrong here: the link is the other half of this pair, and flagging on the
   * pick greeted a correct link with "Isi link dan pilih akun affiliate" the
   * instant focus landed on the very control being filled (reported
   * 2026-09-25). The message belongs to the LINK being finished and abandoned,
   * or to Save on a row nobody touched.
   *
   * This used to be a bare `useState` set from every `onBlur`. That fires on
   * focus moving alone, so tabbing past the row greeted an untouched editor
   * with "Isi link…" — and the message a form has to work for is the one that
   * shows up when it is least wanted. The gate is the point of the hook; see
   * hooks/use-touched-field.ts for why it exists at all.
   */
  const linkField = useTouchedField(setLinkDraft)
  const [saving, setSaving] = useState(false)
  // Affiliate-link writes require both page Edit and the narrower affiliate
  // entitlement; unknown identity never grants controls.
  const { user: currentUser } = useCurrentUser()
  const canManage = currentUser !== null &&
    hasPagePermission(currentUser, '/brand-product', 'edit') &&
    canEditAffiliateLinks(currentUser)

  const reload = useCallback(async () => {
    try {
      const [linksRes, accountsRes] = await Promise.all([
        fetch(`/api/products/${productId}/affiliate-links`),
        // Link owners live in the registry now (ADR-0009): active shopee/tiktok Akun.
        fetch('/api/options?scope=products'),
      ])
      const linksData = await linksRes.json()
      const accountsData = await accountsRes.json()
      setLinks(linksData.links as AffiliateLinkRow[])
      setAccounts(toAccountOptions(accountsData.accounts ?? [], AFFILIATE_PLATFORMS))
    } catch {
      toast.error('Gagal memuat link affiliate')
    }
  }, [productId])

  useEffect(() => {
    void reload()
  }, [reload])

  // Refresh the panel when the tab regains visibility after account changes elsewhere.
  useEffect(() => {
    const onFocus = () => void reload()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload])

  const startEdit = (platform: AffiliatePlatform) => {
    const existing = links?.find((l) => l.platform === platform)
    setEditingPlatform(platform)
    setLinkDraft(existing?.link ?? '')
    setAccountDraft(existing?.accountId ?? null)
    setAttempted(false)
    // Clear the gate when the editor opens on ANOTHER platform: switching from
    // a half-filled Shopee row to TikTok must not greet the new row with the
    // previous row's complaint.
    linkField.reset()
  }

  const saveLink = async () => {
    if (!editingPlatform) return
    if (!linkDraft.trim() || !accountDraft || linkFormatError) {
      setAttempted(true)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/products/${productId}/affiliate-links`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ platform: editingPlatform, link: linkDraft.trim(), accountId: accountDraft }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error ?? 'Gagal menyimpan link affiliate')
        return
      }
      toast.success(`${affiliateLinkLabel(editingPlatform)} disimpan`)
      setEditingPlatform(null)
      await reload()
      router.refresh()
    } catch {
      toast.error('Gagal menyimpan link affiliate')
    } finally {
      setSaving(false)
    }
  }

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} disalin!`)
    } catch {
      toast.error('Gagal menyalin')
    }
  }

  /**
   * The link's FORMAT, read against the platform being edited.
   *
   * The server has always refused a link that clearly belongs to another
   * platform (route.ts calls the same helper), but the refusal only arrived as
   * a toast after Save — so a Shopee row holding a tiktok.com URL showed no
   * sign of a problem until the round trip. Same helper, same rule, checked on
   * every keystroke, exactly as `product-edit-panel` does for the catalogue
   * links right above this section.
   *
   * Null for an empty draft, so the "wajib diisi" message below owns that case
   * and the two never overlap.
   */
  const linkFormatError = editingPlatform ? platformLinkError(editingPlatform, linkDraft) : null

  /**
   * What the ONE message is allowed to complain about.
   *
   * `linkField` gates on the LINK's own typing, so it speaks when the link is
   * left unfinished or wrong. It must NOT speak for the account: an empty
   * account field is where the operator is ABOUT to go, not a mistake they
   * have made, and flagging it there greeted a correctly filled link with
   * "Isi link dan pilih akun affiliate" the moment focus moved off it
   * (reported 2026-09-25).
   *
   * So the message is shown when EITHER the link is wrong/empty and was
   * touched, OR Save was pressed on an incomplete row. The account's emptiness
   * is never volunteered on its own — `attempted` is the only thing that
   * reveals it, which is also the only moment the operator has actually
   * declared the row finished.
   */
  const showRequiredMessage = linkField.show(
    !linkDraft.trim() || linkFormatError !== null,
    attempted,
  ) && (linkFormatError !== null || !linkDraft.trim() || attempted)

  const renderPlatform = (platform: AffiliatePlatform) => {
    const label = platformName(platform)
    const linkLabel = affiliateLinkLabel(platform)
    const row = links?.find((l) => l.platform === platform)

    if (editingPlatform === platform) {
      const eligible = accounts.filter((a) => a.platform === platform)
      return (
        <Field
          key={platform}
          // Every gate on this row goes through `linkField` or through
          // `showRequiredMessage` (already gated). The raw
          // `linkFormatError !== null` that used to sit here reddened the label
          // from the first keystroke, ahead of the border below it (2026-10-01).
          data-invalid={
            (linkField.show(linkFormatError, attempted) || showRequiredMessage) || undefined
          }
        >
          <FieldLabel>{linkLabel}</FieldLabel>
          <div className="flex flex-col gap-2">
            <Input
              value={linkDraft}
              onChange={(e) => linkField.handlers.onChange(e.target.value)}
              onBlur={linkField.handlers.onBlur}
              placeholder={platform === 'shopee' ? 's.shopee.co.id/...' : 'vt.tiktok.com/...'}
              aria-invalid={
                // `linkField.show(...)` rather than the raw error, so the
                // border obeys the same blur-then-save timing the New Product
                // form's affiliate rows use (2026-10-01). The raw
                // `linkFormatError !== null` fires from the FIRST keystroke:
                // a half-typed `vt.tik` is mid-typing, not a wrong link, and
                // reddening it while the operator is mid-word is the same
                // mistake the New Product form had.

                // `showRequiredMessage` still forces it on submit — it is
                // already `linkField.show(...) && (...)`, so the OR here adds
                // only the submit case the field's own flag cannot see.
                linkField.show(linkFormatError, attempted) ||
                linkField.invalid(!linkDraft.trim(), attempted) || undefined
              }
            />
            <Select
              value={accountDraft ?? undefined}
              onValueChange={setAccountDraft}
            >
              {/* Carries the LINK's format error as well as its own. The two
                  controls are one row, and a red link sitting above a grey
                  account Select read as "the account is fine" — which it may
                  be, while the row is still not submittable. The account's OWN
                  emptiness stays save-only, though: an empty Select is where
                  the operator is about to go, not a fault (see
                  `showRequiredMessage`). */}
              <SelectTrigger
                // `text-foreground` + `*:text-foreground` cancel the inherited
                // red (2026-10-02). `Field` carries
                // `data-[invalid=true]:text-destructive`, which the value text
                // INSIDE this trigger inherits — so dropping `aria-invalid`
                // made the border right while the account name stayed red,
                // reading as "this account is wrong". The pick is never at
                // fault, and now neither its border nor its text says it is.
                className="w-full text-foreground *:text-foreground"
                // NEVER red (2026-10-01), matching the rule the New Product form
                // now uses for its own affiliate rows. Deliberately NO
                // `aria-invalid` attribute at all, rather than one set to
                // `false` — so nothing here can be wired back up by reflex.

                // This row used to redden the account picker for the LINK's
                // format error, on the reasoning that "the two controls are one
                // row". But the account pick is a way FORWARD: the operator
                // reaches it next, and reddening it says the control they are
                // about to use is the problem. The link Input and the message
                // under it already say the whole truth — a red picker beside
                // them only added blame to an innocent field.

                // The account's OWN emptiness also stays save-only, as
                // `showRequiredMessage` documents.
              >
                <SelectValue placeholder="Pilih akun affiliate" />
              </SelectTrigger>
              <SelectContent>
                {eligible.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {eligible.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Belum ada Akun Affiliate {label}. Tambahkan dulu di halaman Akun.
              </p>
            )}
            {/* The message follows the SAME gate as the border above (2026-10-01) —
                what is red and what is said must not disagree. It used to show
                the moment the error existed, which meant a message appeared
                while the operator was still typing the first few characters of
                a correct link. */}
            {linkField.show(linkFormatError, attempted) && linkFormatError !== null && (
              <p className="text-sm text-destructive">{linkFormatError}</p>
            )}
            {linkFormatError === null && showRequiredMessage && (
              <p className="text-sm text-destructive">Isi link dan pilih akun affiliate.</p>
            )}
            {linkFormatError === null &&
              linkDraft.trim().length > 0 &&
              affiliateLinkWarningMessage(platform, linkDraft) && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                  {affiliateLinkWarningMessage(platform, linkDraft)}
                </p>
              )}
            <div className="flex justify-end gap-2">
              {/* Batal left, Simpan right (2026-10-02). The pair used to sit
                  hard left in the order Simpan-then-Batal, which was the only
                  action row in the app that disagreed with every other one —
                  `product-edit-panel`, `account-form-dialog`, and this form's
                  own footer all read right-aligned with the primary action
                  outermost. It also put the committing button on the inner side,
                  away from the panel's own right edge. */}
              <Button size="sm" variant="ghost" onClick={() => setEditingPlatform(null)} disabled={saving}>
                Batal
              </Button>
              <Button size="sm" onClick={() => void saveLink()} disabled={saving}>
                {saving ? 'Menyimpan...' : 'Simpan'}
              </Button>
            </div>
          </div>
        </Field>
      )
    }

    if (!row) {
      return (
        <Field key={platform}>
          <FieldLabel>{linkLabel}</FieldLabel>
          {/* Same wrapping rule as the filled row: the drawer is narrow, so the
              action must be able to drop below the text rather than clip. */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1 text-sm text-muted-foreground">
              {canManage
                ? 'Belum ada — komentar memakai link produk langsung'
                : 'Belum ada — hanya admin atau editor yang diberi hak yang bisa mengisi'}
            </span>
            {canManage && (
              <Button size="sm" variant="outline" onClick={() => startEdit(platform)}>
                + Tambah
              </Button>
            )}
          </div>
        </Field>
      )
    }

    return (
      <Field key={platform}>
        <FieldLabel>
          {linkLabel}{' '}
          {/* The owner sits next to the label: it answers "commission goes to
              whom?" — the question the affiliate link exists to answer. */}
          <Badge variant="secondary" className="ml-1 align-middle">
            {row.accountName}
          </Badge>
          {classifyAffiliateLink(platform, row.link) === 'catalog_warning' && (
            <Badge
              variant="outline"
              className="ml-1.5 align-middle border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
            >
              Link katalog (cek komisi)
            </Badge>
          )}
        </FieldLabel>
        {/* The drawer is only as wide as the 9:16 carousel card (<=480px), so
            a long link plus three buttons overflows and silently clips the last
            one — which is how "Hapus" seemed to be missing. flex-wrap drops the
            actions onto their own row instead of pushing them out of view, and
            a min-width on the link keeps the row from collapsing to nothing. */}
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={row.link}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 flex-1 basis-full truncate rounded-md border border-transparent bg-muted/40 p-2 text-xs transition-colors hover:border-border hover:bg-muted/60 sm:basis-auto"
          >
            {row.link}
          </a>
          <div className="flex shrink-0 items-center gap-1">
            {/* Salin stays available to everyone: it only copies to the
                clipboard and changes nothing. */}
            <Button size="sm" variant="ghost" onClick={() => void copyToClipboard(row.link, linkLabel)}>
              Salin
            </Button>
            {canManage && (
              <Button size="sm" variant="ghost" onClick={() => startEdit(platform)}>
                Ganti
              </Button>
            )}
          </div>
        </div>
      </Field>
    )
  }

  // No Separator in here: BOTH callers already draw one above this section
  // (product-edit-panel, product-registry-drawer), which showed up as a double
  // rule. The divider is the CALLER's to place, so the section stays a pure
  // block of fields that can be dropped anywhere.
  if (links === null) {
    return (
      <FieldGroup>
        <div className="h-16 animate-pulse rounded-md bg-muted" />
      </FieldGroup>
    )
  }

  return (
    <FieldGroup>
      {canManage ? renderPlatform('shopee') : (
        <Field>
          <FieldLabel>{affiliateLinkLabel('shopee')}</FieldLabel>
          <p className="text-sm text-muted-foreground">Hanya bisa diisi oleh staff yang memiliki akses.</p>
        </Field>
      )}
    </FieldGroup>
  )
}
