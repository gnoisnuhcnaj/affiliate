'use client'

import { useEffect, useMemo, useState } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field, FieldLabel } from '@/components/ui/field'
import { ACCOUNTS_API } from '@/lib/api-paths'
import { toAccountOptions, type PickerAccountOption } from '@/lib/account-options'
import { normalizeUsername } from '@/lib/auto-schedule'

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
}: {
  /** The chosen handle, without the `@`. Null until one is picked. */
  value: string | null
  onChange: (username: string | null) => void
  disabled: boolean
}) {
  const [options, setOptions] = useState<PickerAccountOption[] | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(ACCOUNTS_API)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return
        const accounts = toAccountOptions((data?.accounts ?? []) as [])
        // One entry per HANDLE, not per row: `normalizeUsername` folds the
        // platform-specific `@` away, so four rows of one account collapse to a
        // single option instead of four identical ones.
        const byName = new Map<string, PickerAccountOption>()
        for (const account of accounts) {
          const key = normalizeUsername(account.name)
          if (key === '' || byName.has(key)) continue
          byName.set(key, { ...account, name: key })
        }
        setOptions([...byName.values()].sort((a, b) => a.name.localeCompare(b.name)))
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

  return (
    <Field>
      <FieldLabel htmlFor="content-account">Akun untuk konten ini</FieldLabel>
      <Select
        value={value ?? undefined}
        onValueChange={(next) => onChange(next === NONE ? null : next)}
        disabled={disabled || options === null || count === 0}
      >
        <SelectTrigger id="content-account" className="w-full">
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          {options?.map((option) => (
            <SelectItem key={option.id} value={option.name}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">
        Satu username dipakai untuk semua platform. Platform yang tidak punya akun dengan nama ini
        akan tampil “No Account”.
      </p>
    </Field>
  )
}

/** Sentinel for "cleared" — Select refuses an empty string as a value. */
const NONE = '__none__'
