'use client'

import { Link2 } from 'lucide-react'
import { PlatformLogoMark } from '@/components/accounts-shared-ui'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import {
  isCrossPostChild,
  type LinkRoute,
  type PlatformBlocker,
  type RegisterPlatform,
  type RegisterPlatformPlan,
} from '@/lib/register-publication-plan'
import {
  SETTINGS_CARD,
  SETTINGS_HEADING,
  SETTINGS_HINT,
  SETTINGS_ROW,
  SETTINGS_TEXTAREA,
  SETTINGS_VALUE,
} from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'

export const PLATFORM_LABELS: Record<RegisterPlatform, string> = {
  tiktok: 'TikTok',
  shopee: 'Shopee',
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
}

const ROUTE_LABELS: Record<LinkRoute, string> = {
  cart: 'Keranjang langsung',
  cart_later: 'Keranjang menyusul',
  cart_manual: 'Keranjang manual',
  second_caption: 'Link caption 2',
  comment: 'Link komentar',
  link_manual: 'Link manual',
  none: 'Tanpa link',
}

const BLOCKER_LABELS: Record<PlatformBlocker, string> = {
  no_account: 'Belum ada akun',
  carousel: 'Posting manual',
  no_device: 'Belum ada HP',
  device_issue: 'Cek login HP',
  not_connected: 'Buffer belum siap',
  cart_missing: 'Keranjang belum aktif',
}

const CART_ROUTES: ReadonlySet<LinkRoute> = new Set(['cart', 'cart_later', 'cart_manual'])

const LINE = 'pointer-events-none absolute left-[29px] transition-colors duration-150'

/** Same curved tree as the Account page: trunk from Instagram, one elbow per child. */
function CrossPostConnector({
  last,
  active,
  trunkActive,
  nextActive,
}: {
  last: boolean
  active: boolean
  trunkActive: boolean
  nextActive: boolean
}) {
  const tone = (on: boolean) => (on ? 'border-sky-500/60' : 'border-border')
  if (last) {
    return (
      <span
        aria-hidden="true"
        className={cn(LINE, 'top-0 h-1/2 w-5 rounded-bl-lg border-b-[1.5px] border-l-[1.5px]', tone(active))}
      />
    )
  }
  return (
    <>
      <span aria-hidden="true" className={cn(LINE, '-top-3 z-[1] h-[calc(50%+12px)] border-l-[1.5px]', tone(trunkActive))} />
      <span aria-hidden="true" className={cn(LINE, 'top-1/2 bottom-0 z-[1] border-l-[1.5px]', tone(nextActive))} />
      <span
        aria-hidden="true"
        className={cn(LINE, 'top-[calc(50%-8px)] h-2 w-5 rounded-bl-md border-b-[1.5px] border-l-[1.5px]', active ? 'z-[2]' : 'z-0', tone(active))}
      />
    </>
  )
}

/** Which platforms the new Content goes to, and how each one carries its link. */
export function RegisterPlatformsField({
  plans,
  onToggle,
  disabled,
  invalid,
}: {
  plans: RegisterPlatformPlan[]
  onToggle: (platform: RegisterPlatform, on: boolean) => void
  disabled: boolean
  invalid: boolean
}) {
  const linked = new Set(plans.filter((plan) => plan.linked).map((plan) => plan.platform))
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel className={SETTINGS_HEADING}>Platform</FieldLabel>
      <FieldGroup className={SETTINGS_CARD}>
        {plans.map((plan) => {
          const child = isCrossPostChild(plan.platform)
          const postable = plan.blocker === null
          const id = `register-platform-${plan.platform}`
          const label = PLATFORM_LABELS[plan.platform]
          return (
            <Field
              key={plan.platform}
              orientation="horizontal"
              className={cn(SETTINGS_ROW, 'gap-2', child && 'pl-[3.25rem]', (child || plan.platform === 'instagram') && 'not-last:after:left-[3.25rem]')}
            >
              {child && (
                <CrossPostConnector
                  last={plan.platform === 'threads'}
                  active={plan.linked}
                  trunkActive={linked.size > 0}
                  nextActive={linked.has('threads')}
                />
              )}
              <label
                htmlFor={id}
                className={cn('flex min-w-0 items-center gap-2 self-stretch sm:gap-2.5', postable && !plan.linked && 'cursor-pointer')}
              >
                <Checkbox
                  id={id}
                  // One locked row must not fade the others in the same field.
                  className="size-[18px] rounded-full group-has-disabled/field:opacity-100 disabled:opacity-50!"
                  checked={plan.selected}
                  disabled={disabled || !postable || plan.linked}
                  aria-invalid={invalid || undefined}
                  onCheckedChange={(next) => onToggle(plan.platform, next === true)}
                />
                <PlatformLogoMark
                  platform={plan.platform}
                  size="sm"
                  className={cn('rounded-full', !postable && 'opacity-45 grayscale')}
                />
                <span className="truncate">{label}</span>
              </label>
              {plan.linked && (
                <span
                  role="img"
                  aria-label="Ikut cross-post Instagram"
                  title="Ikut cross-post Instagram. Atur di halaman Account."
                  className="shrink-0 text-sky-600 dark:text-sky-400"
                >
                  <Link2 className="size-4" aria-hidden="true" />
                </span>
              )}
              <span className={cn(SETTINGS_VALUE, 'shrink-0 text-sm sm:text-sm', postable && CART_ROUTES.has(plan.route) && 'text-success-foreground dark:text-success')}>
                {plan.blocker ? BLOCKER_LABELS[plan.blocker] : ROUTE_LABELS[plan.route]}
              </span>
            </Field>
          )
        })}
      </FieldGroup>
      {linked.size > 0 && (
        <p className={SETTINGS_HINT}>Link untuk hasil cross-post ditambahkan sendiri setelah tayang.</p>
      )}
      {invalid && <FieldError className="px-5">Pilih minimal satu platform, atau pilih Simpan tanpa jadwal di Jadwal.</FieldError>}
    </Field>
  )
}

/** The text that carries the affiliate links for Threads and cart-less Facebook. */
export function RegisterSecondCaptionField({
  value,
  onChange,
  links,
  targets,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  links: { id: string; name: string; link: string | null }[]
  targets: string
  disabled: boolean
}) {
  return (
    <Field>
      <FieldLabel htmlFor="register-second-caption" className={SETTINGS_HEADING}>Caption Kedua</FieldLabel>
      <FieldGroup className={SETTINGS_CARD}>
        <Textarea
          id="register-second-caption"
          rows={2}
          className={cn(SETTINGS_TEXTAREA, 'min-h-20')}
          value={value}
          disabled={disabled}
          placeholder="Tulis ajakan sebelum link produk"
          onChange={(event) => onChange(event.target.value)}
        />
        {links.length > 0 && (
          <ul className="flex flex-col gap-1 border-t px-5 py-3 text-[13px]" aria-label="Link otomatis">
            {links.map((entry) => (
              <li key={entry.id} className="flex min-w-0 gap-2">
                <span className="max-w-[45%] shrink-0 truncate">{entry.name}</span>
                <span className={cn('truncate', entry.link ? 'text-muted-foreground' : 'text-destructive')}>{entry.link ?? 'Belum ada link affiliate'}</span>
              </li>
            ))}
          </ul>
        )}
      </FieldGroup>
      <p className={SETTINGS_HINT}>Untuk {targets}. Link ditambahkan otomatis.</p>
    </Field>
  )
}
