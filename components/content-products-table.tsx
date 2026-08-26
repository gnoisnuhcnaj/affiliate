'use client'

import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Ellipsis, Plus, Trash2 } from 'lucide-react'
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
import type { UploadableProduct } from './gallery-upload-sheet'

/**
 * "Produk" field of + New Content (ADR-0008): an ordered mini-table of the
 * content's featured products. Row order matters — position 1 is the PRIMARY
 * product whose Shopee link becomes {link} in the agent caption.
 */
export function ContentProductsTable({
  products,
  selected,
  onChange,
}: {
  /** Full registered catalog to pick from. */
  products: UploadableProduct[]
  /** Currently featured products, ordered (primary first). */
  selected: UploadableProduct[]
  onChange: (next: UploadableProduct[]) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  // Search-as-you-type: the suggestion list stays hidden until something is
  // actually typed — opening the picker alone shows only the hint below.
  const [search, setSearch] = useState('')

  const available = useMemo(() => {
    const chosen = new Set(selected.map((p) => p.id))
    return products.filter((p) => !chosen.has(p.id))
  }, [products, selected])

  const add = (product: UploadableProduct) => onChange([...selected, product])
  const removeAt = (index: number) => onChange(selected.filter((_, i) => i !== index))
  const move = (from: number, to: number) => {
    if (to < 0 || to >= selected.length) return
    const next = [...selected]
    const [row] = next.splice(from, 1)
    next.splice(to, 0, row)
    onChange(next)
  }

  return (
    <div className="flex flex-col gap-2">
      {selected.length > 0 ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Brand</TableHead>
                <TableHead>Product</TableHead>
                <TableHead className="w-10" />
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
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-xs" aria-label={`Aksi produk ${p.name}`}>
                          <Ellipsis />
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
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Belum ada produk dipilih.</p>
      )}

      {/* Searchable picker — opens empty (hint only); suggestions appear once
          the user types. Picking one closes the picker; already-selected
          products stay hidden. */}
      <Popover
        open={pickerOpen}
        onOpenChange={(next) => {
          setPickerOpen(next)
          if (!next) setSearch('')
        }}
      >
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="w-fit">
            <Plus />
            Tambah produk
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[320px] p-0" align="start">
          <Command value={search} onValueChange={setSearch}>
            <CommandInput placeholder="Cari brand atau produk..." />
            <CommandList>
              {search.trim().length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Ketik brand atau nama produk untuk mencari…
                </p>
              ) : (
                <>
                  <CommandEmpty>Tidak ada produk cocok.</CommandEmpty>
                  <CommandGroup>
                    {available.map((p) => (
                      <CommandItem
                        key={p.id}
                        value={`${p.brand} ${p.name}`}
                        onSelect={() => {
                          add(p)
                          setPickerOpen(false)
                          setSearch('')
                        }}
                      >
                        <span className="text-muted-foreground">{p.brand}</span>&nbsp;{p.name}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
