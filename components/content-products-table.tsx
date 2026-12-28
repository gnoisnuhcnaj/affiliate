'use client'

import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, MoreVertical, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { SETTINGS_ROW } from '@/lib/settings-list-styles'
import { cn } from '@/lib/utils'
import type { UploadableProduct } from './content-upload-sheet'

/**
 * "Produk" field of + New Content (ADR-0008): an ordered mini-table of the
 * content's featured products. Row order matters — position 1 is the PRIMARY
 * product whose Shopee link becomes {link} in the agent caption.
 *
 * readOnly mode renders just the table (no action column, no picker) so
 * detail views can list their snapshot rows with the exact same markup.
 */
export function ContentProductsTable({
  products,
  selected,
  onChange,
  readOnly = false,
  showEmptyHint = true,
  list = false,
}: {
  /** Settings-row look for a grouped card instead of the bordered table. */
  list?: boolean
  /** Full registered catalog to pick from. */
  products: UploadableProduct[]
  /** Currently featured products, ordered (primary first). */
  selected: UploadableProduct[]
  /** Called with the next selection; omitted together with readOnly. */
  onChange?: (next: UploadableProduct[]) => void
  /** List-only mode for detail views — hides reorder/remove and the picker. */
  readOnly?: boolean
  /**
   * Show "Belum ada produk dipilih." under an empty table (2026-09-24).
   *
   * Off in the New Content form, where the field already has a label and the
   * operator is mid-task; a third piece of prose under an empty table only
   * restates what the empty table shows. Detail views keep it — there it is the
   * whole answer to "why is this list empty?".
   */
  showEmptyHint?: boolean
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  // Controlled so a fresh open always starts from an unfiltered list.
  const [search, setSearch] = useState('')

  const available = useMemo(() => {
    const chosen = new Set(selected.map((p) => p.id))
    return products.filter((p) => !chosen.has(p.id))
  }, [products, selected])

  /** Suggestions grouped by brand (alphabetical), one CommandGroup each. */
  const brandGroups = useMemo(() => {
    const map = new Map<string, UploadableProduct[]>()
    for (const p of available) {
      const brand = p.brand.trim() || 'Tanpa brand'
      const rows = map.get(brand)
      if (rows) rows.push(p)
      else map.set(brand, [p])
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [available])

  const add = (product: UploadableProduct) => onChange?.([...selected, product])
  const removeAt = (index: number) => onChange?.(selected.filter((_, i) => i !== index))
  const move = (from: number, to: number) => {
    if (!onChange) return
    if (to < 0 || to >= selected.length) return
    const next = [...selected]
    const [row] = next.splice(from, 1)
    next.splice(to, 0, row)
    onChange(next)
  }

  const actions = (p: UploadableProduct, index: number) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Aksi produk ${p.name}`}>
          <MoreVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={index === 0} onClick={() => move(index, index - 1)}>
          <ArrowUp />
          Naikkan
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={index === selected.length - 1}
          onClick={() => move(index, index + 1)}
        >
          <ArrowDown />
          Turunkan
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => removeAt(index)}>
          <Trash2 />
          Hapus
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <div className={cn('flex flex-col', !list && 'gap-2')}>
      {list ? (
        selected.map((p, index) => (
          <div key={p.id} className={cn(SETTINGS_ROW, 'flex pr-3')}>
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            <span className="max-w-[35%] shrink-0 truncate text-muted-foreground">{p.brand}</span>
            {!readOnly && actions(p, index)}
          </div>
        ))
      ) : selected.length > 0 ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Brand</TableHead>
                <TableHead>Product</TableHead>
                {!readOnly && <TableHead className="w-12 min-w-12 max-w-12 px-2" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {selected.map((p, index) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-32">
                    <span className="block truncate">{p.brand}</span>
                  </TableCell>
                  <TableCell className="max-w-44">
                    <span className="block truncate font-medium">{p.name}</span>
                  </TableCell>
                  {!readOnly && (
                    <TableCell className="w-12 min-w-12 max-w-12 px-2 text-right">
                      {actions(p, index)}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        showEmptyHint && <p className="text-xs text-muted-foreground">Belum ada produk dipilih.</p>
      )}

      {/* Combobox picker — opens straight into the full catalog grouped by
          brand (heading per brand); typing filters across groups. Picking one
          closes the picker; already-selected products stay hidden. Hidden in
          readOnly mode — detail views only LIST the snapshot rows. */}
      {!readOnly && (
        <Popover
          open={pickerOpen}
          onOpenChange={(next) => {
            setPickerOpen(next)
            setSearch('')
          }}
        >
          <PopoverTrigger asChild>
            <Button
              variant={list ? 'ghost' : 'outline'}
              size="sm"
              className={list ? 'h-13 w-full justify-start gap-2.5 rounded-none px-5 text-base font-normal sm:text-[15px] ' + (selected.length ? 'text-muted-foreground' : 'text-sky-600 hover:text-sky-600 dark:text-sky-400') : 'w-fit'}
            >
              <Plus />
              Tambah produk
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[320px] p-0" align="start">
            <Command value={search} onValueChange={setSearch}>
              <CommandInput placeholder="Cari brand atau produk..." />
              <CommandList>
                <CommandEmpty>Tidak ada produk cocok.</CommandEmpty>
                {brandGroups.map(([brand, items]) => (
                  <CommandGroup key={brand} heading={brand}>
                    {items.map((p) => (
                      <CommandItem
                        key={p.id}
                        // Brand stays in the search value even though the label
                        // omits it — the group heading already names it.
                        value={`${p.brand} ${p.name}`}
                        onSelect={() => {
                          add(p)
                          setPickerOpen(false)
                          setSearch('')
                        }}
                      >
                        {p.name}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
