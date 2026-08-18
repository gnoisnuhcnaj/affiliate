'use client'

import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { motion } from 'motion/react'
import { Autocomplete } from '@/components/autocomplete-combobox'
import { InView } from '@/components/core/in-view'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime } from '@/lib/format'
import { downloadPhotoFilename } from '@/lib/photos'

/** motion-enhanced shadcn TableRow — keeps the native tr semantics and styling. */
const MotionTableRow = motion.create(TableRow)

export interface ProductRow {
  id: string
  brand: string
  name: string
  photoFilename: string
  shopeeLink: string
  tiktokLink: string | null
  picName: string
  createdAt: string
}

export function ProductsList({ products }: { products: ProductRow[] }) {
  const [search, setSearch] = useState('')
  const [brandFilter, setBrandFilter] = useState<string | null>(null)
  const [picFilter, setPicFilter] = useState<string | null>(null)

  const brandOptions = useMemo(() => [...new Set(products.map((p) => p.brand))].filter(Boolean).sort(), [products])
  const picOptions = useMemo(() => [...new Set(products.map((p) => p.picName))].filter(Boolean).sort(), [products])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((p) => {
      const matchSearch = !q || p.name.toLowerCase().includes(q)
      const matchBrand = brandFilter === null || p.brand === brandFilter
      const matchPic = picFilter === null || p.picName === picFilter
      return matchSearch && matchBrand && matchPic
    })
  }, [products, search, brandFilter, picFilter])

  const hasFilter = search.trim() !== '' || brandFilter !== null || picFilter !== null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama produk..."
          className="max-w-xs"
        />
        <Autocomplete options={brandOptions} value={brandFilter} onChange={setBrandFilter} placeholder="Semua brand" allowAll className="w-44" />
        <Autocomplete options={picOptions} value={picFilter} onChange={setPicFilter} placeholder="Semua PIC" allowAll className="w-44" />
        {hasFilter && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('')
              setBrandFilter(null)
              setPicFilter(null)
            }}
          >
            Reset
          </Button>
        )}
        {hasFilter && (
          <span className="text-sm text-muted-foreground">
            {filtered.length} dari {products.length} produk
          </span>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {products.length === 0 ? 'Belum ada produk terdaftar. Daftarkan produk brand pertama Anda.' : 'Tidak ada produk yang cocok dengan filter.'}
        </p>
      ) : (
        <InView
          viewOptions={{ once: true, margin: '0px 0px -80px 0px' }}
          variants={{
            hidden: { opacity: 0 },
            visible: { opacity: 1, transition: { staggerChildren: 0.04 } },
          }}
        >
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Foto</TableHead>
                  <TableHead>Brand</TableHead>
                  <TableHead>Nama Produk</TableHead>
                  <TableHead>Link Shopee</TableHead>
                  <TableHead>Link TikTok</TableHead>
                  <TableHead>PIC</TableHead>
                  <TableHead>Didaftarkan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((product) => (
                  <MotionTableRow
                    key={product.id}
                    variants={{
                      hidden: { opacity: 0, y: 6 },
                      visible: { opacity: 1, y: 0 },
                    }}
                  >
                  <TableCell>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/photos/${product.photoFilename}`}
                      alt={`${product.brand} ${product.name}`}
                      className="aspect-[4/5] w-14 rounded object-cover"
                    />
                    <Button
                      asChild
                      variant="ghost"
                      size="icon-xs"
                      className="mt-1"
                    >
                      <a
                        href={`/photos/${product.photoFilename}`}
                        download={downloadPhotoFilename(product.photoFilename, { brand: product.brand, name: product.name })}
                        aria-label={`Download foto ${product.brand} ${product.name}`}
                      >
                        <Download />
                        <span className="sr-only">Download</span>
                      </a>
                    </Button>
                  </TableCell>
                  <TableCell className="font-medium">{product.brand}</TableCell>
                  <TableCell>{product.name}</TableCell>
                  <TableCell>
                    <a
                      href={product.shopeeLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block max-w-48 truncate text-primary underline-offset-2 hover:underline"
                    >
                      {product.shopeeLink}
                    </a>
                  </TableCell>
                  <TableCell>
                    {product.tiktokLink ? (
                      <a
                        href={product.tiktokLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block max-w-48 truncate text-primary underline-offset-2 hover:underline"
                      >
                        {product.tiktokLink}
                      </a>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                    <TableCell>{product.picName}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(product.createdAt)}</TableCell>
                  </MotionTableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </InView>
      )}
    </div>
  )
}
