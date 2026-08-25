'use client'

import { useState } from 'react'
import { Check, ChevronsUpDown, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export interface ProductOption {
  id: string
  name: string
  brand: string
}

/** Multi-select Produk untuk registrasi Content — popover + command list, badge untuk terpilih. */
export function ProductMultiSelect({
  products,
  selected,
  onChange,
}: {
  products: ProductOption[]
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const [open, setOpen] = useState(false)

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id])
  }

  const byId = new Map(products.map((p) => [p.id, p]))

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
            {selected.length > 0 ? `${selected.length} produk dipilih` : 'Pilih produk yang difeature'}
            <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[320px] p-0" align="start">
          <Command>
            <CommandInput placeholder="Cari produk..." />
            <CommandList>
              <CommandEmpty>Tidak ada produk cocok.</CommandEmpty>
              <CommandGroup>
                {products.map((p) => (
                  <CommandItem key={p.id} value={`${p.brand} ${p.name}`} onSelect={() => toggle(p.id)}>
                    <Check className={`mr-2 size-4 ${selected.includes(p.id) ? 'opacity-100' : 'opacity-0'}`} />
                    <span className="text-muted-foreground">{p.brand}</span>&nbsp;{p.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((id) => {
            const p = byId.get(id)
            return (
              <Badge key={id} variant="secondary">
                {p ? `${p.brand} · ${p.name}` : id}
                <button
                  type="button"
                  aria-label={`Hapus ${p?.name ?? id}`}
                  className="ml-1 rounded-full outline-none hover:bg-foreground/10"
                  onClick={() => toggle(id)}
                >
                  <X className="size-3" />
                </button>
              </Badge>
            )
          })}
        </div>
      )}
    </div>
  )
}
