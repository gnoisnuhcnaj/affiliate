'use client'

import { useEffect, useMemo, useState } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { type PickerAccountOption } from '@/lib/account-options'
import { accountIdentityKey } from '@/lib/auto-schedule'
import type { AccountDeviceSlotSummary } from '@/lib/device-slot-types'

/**
 * One Akun for the whole Content (2026-09-26).
 *
 * The registry is keyed (platform, username), so a NAME is legitimately four
 * rows — one per platform — and the registry itself already refuses duplicates
 * within a platform. Picking the name once is therefore both enough and
 * correct: each platform is then asked the only question that matters, "do you
 * have this handle?", and answers Waiting or No Account.
 *
 * This replaces the older rule where the TikTok publication named the identity
 * and every other platform had to match it exactly. That never worked in
 * practice: platforms disagree on the `@`, so `@livougroup` on Threads and
 * `livougroup` on TikTok were different identities for one account, and the
 * account a Content had chosen could not reach its own targets.
 *
 * The list is the union of every platform's usernames rather than a picker per
 * platform: one control, one decision, and the operator never has to answer the
 * same question four times.
 */
export function ContentAccountPicker({
  value,
  onChange,
  disabled,
  saving,
  onSave,
}: {
  /** The saved handle, without the `@`. Null until one is saved. */
  value: string | null
  /** Called with the pick the operator wants to commit. */
  onChange: (username: string | null) => void
  disabled: boolean
  /** True while that pick is being written. */
  saving: boolean
  /** Commit the current pick. */
  onSave: () => void
}) {
  const [options, setOptions] = useState<
    Array<PickerAccountOption & { displayLabel: string; slot?: AccountDeviceSlotSummary }> | null
  >(null)
  /**
   * What the operator has chosen but not yet saved.
   *
   * Held apart from `value` because the field LOCKS on save (see below): if the
   * pick were written straight through, the Select would lock the moment it
   * changed and there would be nothing left to confirm. A half-chosen handle
   * that cannot be corrected is worse than one that has not been committed.
   */
  const [draft, setDraft] = useState<string | null>(null)

  /**
   * How this field resets when the Content changes.
   *
   * It is NOT a `useEffect` on `value`: the parent keys the whole picker on the
   * Content id, so React remounts this component and `draft` starts null on its
   * own. An effect would be a setState during render's sibling — same result,
   * one more way to get it wrong, and the repo's lint rule is right to object
   * (2026-09-26).
   */

  useEffect(() => {
    let cancelled = false
    fetch('/api/options?scope=content')
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              accounts?: Array<{
                id: string
                username: string
                groupName?: string | null
                platform: string
              }>
              deviceSlots?: Record<string, AccountDeviceSlotSummary>
            }>)
          : null,
      )
      .then((data) => {
        if (cancelled) return
        const slots = data?.deviceSlots ?? {}
        // One entry per account group (or normalized handle when ungrouped),
        // so multiple platforms with slightly different usernames under one
        // `groupName` collapse into a single clean choice.
        const byIdentity = new Map<
          string,
          PickerAccountOption & { displayLabel: string; slot?: AccountDeviceSlotSummary }
        >()
        for (const account of data?.accounts ?? []) {
          const key = accountIdentityKey(account)
          if (key === '') continue
          const foundSlot =
            slots[`id:${account.id}`] ??
            slots[key] ??
            slots[`legacy:${key}`]
          const existing = byIdentity.get(key)
          if (!existing) {
            byIdentity.set(key, {
              id: account.id,
              name: key,
              platform: account.platform,
              displayLabel: account.groupName?.trim() || key,
              slot: foundSlot,
            })
          } else if (!existing.slot && foundSlot) {
            existing.slot = foundSlot
          }
        }
        setOptions(
          [...byIdentity.values()].sort((a, b) => a.displayLabel.localeCompare(b.displayLabel)),
        )
      })
      .catch(() => setOptions([]))
    return () => {
      cancelled = true
    }
  }, [])

  const count = options?.length ?? 0
  const label = useMemo(() => {
    if (options === null) return 'Memuat akun…'
    if (count === 0) return 'Belum ada akun di Registry'
    return 'Pilih username'
  }, [options, count])

  /**
   * Locked once a name is SAVED (2026-09-26).
   *
   * The handle is the Content's identity: every platform row, every queue row
   * and every chip below already answers "do you have this name?", so changing
   * it after the fact would retroactively rewrite what all of them said. It is
   * also what makes a published post attributable — a Content that could be
   * re-pointed at a different account would leave a history nobody can read.
   *
   * SAVED, not merely chosen — hence the button beside it. Locking on the pick
   * would commit an identity the operator never confirmed, and give them no way
   * back from a misclick. The control stays VISIBLE rather than disappearing:
   * they still need to see which account this Content posts as.
   */
  const locked = value !== null && value !== ''
  const chosen = draft ?? value
  const dirty = !locked && draft !== null && draft !== value

  return (
    <Field>
      <FieldLabel htmlFor="content-account">Account</FieldLabel>
      <div className="flex items-center gap-2">
        <Select
          value={chosen ?? undefined}
          onValueChange={(next) => {
            setDraft(next)
            onChange(next)
          }}
          disabled={disabled || locked || options === null || count === 0}
        >
          <SelectTrigger id="content-account" className="w-full">
            <SelectValue placeholder={label} />
          </SelectTrigger>
          <SelectContent>
            {options?.map((option) => (
              <SelectItem key={option.id} value={option.name}>
                {option.slot
                  ? `${option.displayLabel} · ${option.slot.deviceName} (Slot ${option.slot.slotNumber}/2)`
                  : option.displayLabel}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* Only while there is something to commit. Once saved the Select locks
            and this disappears, so a settled Content shows one control. */}
        {!locked && (
          <Button type="button" size="sm" onClick={onSave} disabled={disabled || saving || !dirty}>
            {saving ? 'Menyimpan…' : 'Simpan'}
          </Button>
        )}
      </div>
    </Field>
  )
}
