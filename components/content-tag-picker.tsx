'use client'

import { Fragment, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from '@/components/ui/combobox'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { normalizeTags } from '@/lib/tags'

/**
 * Multi-select tag picker with free typing (2026-10-07).
 *
 * Built on the shadcn `Combobox` (base-ui) rather than the older
 * `Autocomplete`, because a Content carries MANY tags and the chips row shows
 * them all at once — the single-value Autocomplete would have needed a separate
 * list beside it.
 *
 * Free typing is not a prop of the primitive: base-ui's Combobox only selects
 * from `items`. So a typed value that matches nothing gets its own "Tambah …"
 * row, and picking it commits the text. That is the whole mechanism — the
 * stored list is still just strings, and `normalizeTags` runs on both ends so a
 * tag created here is spelled exactly like one typed into the API.
 *
 * Chips are styled as badges (`rounded-md bg-secondary`) rather than the
 * primitive's default pill, because a tag IS a badge in this app: the same
 * label renders as one in the /uploaded column and in the filter, and a reader
 * should not have to learn two shapes for one concept.
 */
export function ContentTagPicker({
  value,
  onChange,
  suggestions,
  disabled = false,
  id,
}: {
  /** The committed tags, in the operator's order. */
  value: string[]
  /** Called with the whole next list — the caller owns the state. */
  onChange: (tags: string[]) => void
  /** Every tag in use, from `mergeTagSuggestions`. Alphabetical. */
  suggestions: string[]
  disabled?: boolean
  id?: string
}) {
  const anchor = useComboboxAnchor()
  /**
   * The typed text, mirrored from the primitive for ONE decision: whether the
   * "Tambah …" row shows. The input owns its own value (base-ui exposes no
   * controlled-input prop), so clearing it after a create goes through `inputRef`
   * rather than a re-render.
   */
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  /**
   * Suggestions minus the ones already on this Content.
   *
   * Filtering here rather than hiding selected items with CSS: an already-picked
   * tag in the list would be a second way to add it, and picking it would look
   * like it did something. The typed-create row below is the only way to add.
   */
  const available = useMemo(() => {
    const taken = new Set(value.map((t) => t.toLowerCase()))
    return suggestions.filter((s) => !taken.has(s.toLowerCase()))
  }, [suggestions, value])

  /**
   * Whether the typed text is something we can create.
   *
   * Only when it does not already match a suggestion (case-insensitively) and
   * is not already on the Content — otherwise the row would offer to add a
   * duplicate of what the list is already showing.
   */
  const trimmed = query.replace(/\s+/g, ' ').trim()
  const canCreate =
    trimmed !== '' &&
    !value.some((t) => t.toLowerCase() === trimmed.toLowerCase()) &&
    !suggestions.some((s) => s.toLowerCase() === trimmed.toLowerCase())

  const add = (tag: string) => {
    // Through the normalizer so a tag created here is stored exactly as the
    // API would store it — trim, collapsed whitespace, length cap, dedupe.
    onChange(normalizeTags([...value, tag]))
    clearQuery()
  }

  /**
   * Blank the typed text after a create.
   *
   * Deferred by a frame, not written synchronously: base-ui owns this input and
   * re-applies its own value right after our handler runs, so clearing inline
   * was overwritten and the old text stayed on screen with the tag already
   * added (measured 2026-10-07). One macrotask later nothing is competing.
   */
  const clearQuery = () => {
    setQuery('')
    setTimeout(() => {
      if (inputRef.current) inputRef.current.value = ''
    }, 0)
  }

  const remove = (tag: string) => {
    onChange(value.filter((t) => t !== tag))
  }

  return (
    <Combobox
      multiple
      items={available}
      value={value}
      // base-ui hands back the whole next selection; `normalizeTags` guards
      // against a duplicate arriving from any path we did not anticipate.
      onValueChange={(next) => onChange(normalizeTags(next as string[]))}
      // NOT `inputValue`: base-ui's Combobox has no controlled-input prop (only
      // this callback), so the input owns its own text. We mirror it into
      // `query` purely to decide whether the "Tambah …" row should appear.
      onInputValueChange={(next) => setQuery(next)}
      disabled={disabled}
    >
      <ComboboxChips ref={anchor} id={id} aria-invalid={undefined}>
        <ComboboxValue>
          {(values) => (
            <Fragment>
              {(values as string[]).map((tag) => (
                <ComboboxChip
                  key={tag}
                  // Badge shape, not the primitive's pill — see the component
                  // doc comment. `showRemove` keeps the ✕ that base-ui wires up.
                  //
                  // `max-w-full` + `min-w-0` are load-bearing, not polish: the
                  // primitive is `w-fit whitespace-nowrap`, so a 64-character
                  // tag measured 378px inside a 368px chips box and hung past
                  // the form's edge (measured 2026-10-07). Capping at the
                  // container lets the label truncate instead — the full text is
                  // still in the `title`, and the tag itself is unchanged.
                  className="min-w-0 max-w-full rounded-md bg-secondary text-secondary-foreground"
                  aria-label={`Hapus tag ${tag}`}
                  title={tag}
                  onClick={(e) => {
                    // The chip's own remove control handles the ✕; clicking the
                    // label body would otherwise re-open the menu, which reads
                    // as "edit this tag" and does nothing.
                    e.preventDefault()
                    e.stopPropagation()
                    remove(tag)
                  }}
                >
                  {/* The label truncates, the ✕ never does — a chip whose
                      remove button got pushed out of view would be a tag the
                      operator cannot take off. */}
                  <span className="min-w-0 truncate">{tag}</span>
                </ComboboxChip>
              ))}
              <ComboboxChipsInput
                ref={inputRef}
                placeholder={value.length === 0 ? 'Ketik tag, lalu Enter' : ''}
                className="text-sm"
                // Enter creates when there is something creatable, so a tag can
                // be added without aiming at the row. Escape is left to the
                // primitive (it closes the popup).
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canCreate) {
                    e.preventDefault()
                    add(trimmed)
                  }
                }}
              />
            </Fragment>
          )}
        </ComboboxValue>
      </ComboboxChips>

      {/* `pointer-events-auto` is REQUIRED, not styling (measured 2026-10-07).
          The picker lives inside a Radix Dialog, and Radix sets
          `pointer-events: none` on <body> for as long as a modal is open. This
          popup is portaled to <body> — outside the dialog's subtree — so it
          INHERITS that `none` and every option inside it becomes unclickable:
          clicking one closed the popup without selecting anything.

          Radix's own Select does not need this because Radix manages an
          exception for its own layers; base-ui has no idea a Radix modal is
          open. Setting `auto` here re-enables the popup only. */}
      <ComboboxContent anchor={anchor} className="pointer-events-auto">
        {/* The create row sits ABOVE the list and outside ComboboxList: it is
            not a selectable item (base-ui would try to match it against
            `items`), it is a button that commits text. Rendered first so it is
            the nearest target when the operator has just typed something new. */}
        {canCreate && (
          <button
            type="button"
            // preventDefault on pointerdown so the input keeps focus and the
            // click is not stolen by the popup's own dismissal.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => add(trimmed)}
            className={cn(
              'flex w-full cursor-default items-center gap-2 rounded-md p-1.5 text-left text-sm',
              'text-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            <Plus className="size-4 shrink-0" />
            <span>
              Tambah <span className="font-medium">“{trimmed}”</span>
            </span>
          </button>
        )}

        <ComboboxList>
          {(item) => (
            <ComboboxItem key={item} value={item}>
              {/* A dot in the badge colour, not a checkmark: this is a
                  suggestion list, and the check belongs on the chosen ones
                  (which are the chips above). */}
              <Badge variant="secondary" className="rounded-md font-normal">
                {item}
              </Badge>
            </ComboboxItem>
          )}
        </ComboboxList>

        {/* Says why the list is empty — an empty popup with no words reads as
            "this is broken" rather than "nothing matches yet". */}
        {available.length === 0 && !canCreate && (
          <ComboboxEmpty>
            {value.length > 0 ? 'Semua tag sudah dipakai.' : 'Ketik untuk membuat tag baru.'}
          </ComboboxEmpty>
        )}
      </ComboboxContent>
    </Combobox>
  )
}
