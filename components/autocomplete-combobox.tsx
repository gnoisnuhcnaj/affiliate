'use client'

import { useState } from 'react'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@/components/ui/input-group'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

interface AutocompleteProps {
  options: string[]
  value: string | null
  onChange: (value: string | null) => void
  placeholder?: string
  /** Type a name not in the list and add it via the "Tambah" row or Enter. */
  allowCreate?: boolean
  /** Leading "Semua" row + a clear button (filter mode). */
  allowAll?: boolean
  allLabel?: string
  /** Invalid state from a failed submit — red border via aria-invalid. */
  invalid?: boolean
  className?: string
}

/**
 * Type-to-search field: the column itself is the input. Suggestions appear
 * under it while typing; picking one commits it. With allowCreate, a typed
 * name that matches nothing shows a "Tambah …" row (or press Enter) to add
 * it as a new value. Backspace on a committed value re-opens it for editing.
 */
export function Autocomplete({
  options,
  value,
  onChange,
  placeholder = 'Ketik di sini...',
  allowCreate = false,
  allowAll = false,
  allLabel = 'Semua',
  invalid = false,
  className,
}: AutocompleteProps) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(-1)

  const q = query.trim().toLowerCase()
  const matches = q ? options.filter((o) => o.toLowerCase().includes(q)) : options
  const showCreate = allowCreate && q.length > 0 && matches.length === 0
  const displayed = editing ? query : (value ?? '')

  const commit = (v: string | null) => {
    onChange(v)
    setQuery('')
    setEditing(false)
    setOpen(false)
    setHighlight(-1)
  }

  // Blur after typing in create mode keeps the typed text instead of losing it;
  // item clicks use onPointerDown-preventDefault so they win over this blur.
  const handleBlur = () => {
    setOpen(false)
    if (editing && allowCreate && q.length > 0) onChange(query.trim())
    setEditing(false)
    setHighlight(-1)
    if (!allowCreate) setQuery('')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const lastIndex = matches.length - 1 + (showCreate ? 1 : 0)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setHighlight((h) => Math.min(h + 1, lastIndex))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((h) => Math.max(h - 1, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (highlight >= 0 && highlight < matches.length) commit(matches[highlight])
      else if (showCreate) commit(query.trim())
      else if (allowCreate && q.length > 0) commit(query.trim())
      else if (matches.length > 0) commit(matches[0])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      setEditing(false)
      setQuery('')
      setHighlight(-1)
    } else if (e.key === 'Backspace' && !editing && value !== null) {
      // Re-enter editing mode, minus the last character, to modify the selection.
      setEditing(true)
      setQuery(value.slice(0, -1))
      setOpen(true)
    }
  }

  const itemClass = (active: boolean) =>
    cn(
      'relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none select-none',
      active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent hover:text-accent-foreground',
    )

  return (
    // modal=false: Radix' modal focus management fights opening from input focus
    // modal=false: the dropdown must not trap focus from the input.
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      <PopoverAnchor asChild>
        <InputGroup className={cn('h-9', className)}>
          {allowAll && value !== null && (
            <InputGroupAddon align="inline-start">
              <InputGroupButton size="icon-xs" onClick={() => commit(null)} aria-label={allLabel}>
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
          <InputGroupInput
            value={displayed}
            onChange={(e) => {
              setQuery(e.target.value)
              setEditing(true)
              setOpen(true)
              setHighlight(-1)
            }}
            onFocus={() => {
              setEditing(true)
              // Only open when there is something to show — an empty create
              // field stays closed until the user actually types.
              setOpen(allowAll || options.length > 0)
            }}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-invalid={invalid || undefined}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>
              <ChevronDown />
            </InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </PopoverAnchor>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) p-1"
        align="start"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // Dismissal is driven solely by the input's blur handler: the anchor
        // input is not the popover trigger, so Radix' outside-interaction
        // listeners would otherwise close it the instant it opens.
        onPointerDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onFocusOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        {allowAll && (
          <button type="button" onClick={() => commit(null)} className={itemClass(value === null)}>
            <Check className={cn('size-4 shrink-0', value === null ? 'opacity-100' : 'opacity-0')} />
            {allLabel}
          </button>
        )}
        {matches.map((option, index) => (
          <button
            key={option}
            type="button"
            onClick={() => commit(option)}
            className={itemClass(highlight === index)}
          >
            <Check className={cn('size-4 shrink-0', value === option ? 'opacity-100' : 'opacity-0')} />
            {option}
          </button>
        ))}
        {showCreate && (
          <button
            type="button"
            onClick={() => commit(query.trim())}
            className={itemClass(highlight === matches.length)}
          >
            <Plus className="size-4 shrink-0" />
            <span className="font-medium">Tambah “{query.trim()}”</span>
          </button>
        )}
        {!allowAll && matches.length === 0 && !showCreate && (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {allowCreate ? 'Ketik nama baru, lalu tekan Enter.' : 'Tidak ada hasil.'}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
