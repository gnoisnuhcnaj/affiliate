'use client'

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Field, FieldLabel, FieldGroup } from '@/components/ui/field'
import { Copy, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ProductForGallery } from './product-gallery'

interface ProductDetailSheetProps {
  product: ProductForGallery | null
  onClose: () => void
}

export function ProductDetailSheet({ product, onClose }: ProductDetailSheetProps) {
  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} disalin!`)
    } catch (err) {
      toast.error('Gagal menyalin')
    }
  }

  if (!product) return null

  return (
    <Sheet open={!!product} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-[95vw] sm:w-[540px]">
        <div className="flex flex-1 flex-col overflow-y-auto p-4 pt-0 space-y-4">
          {/* Foto */}
          {product.photoFilename ? (
            <div className="overflow-hidden border rounded-lg bg-muted mb-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/photos/${product.photoFilename}`}
                alt={product.name}
                className="h-[300px] w-full object-cover"
              />
            </div>
          ) : (
            <div className="aspect-square border bg-muted flex items-center justify-center mb-4">
              <div className="text-center px-4 py-8">
                <div className="text-5xl font-bold text-muted-foreground mb-3">
                  {product.brand?.charAt(0).toUpperCase() || '?'}
                </div>
                <p className="text-sm text-muted-foreground">No photo available</p>
              </div>
            </div>
          )}

          {/* Fields dengan pattern sama kayak Gallery Upload */}
          <FieldGroup>
            <Field>
              <FieldLabel>Nama Produk</FieldLabel>
              <div className="flex items-start gap-3">
                <span className="font-semibold text-base leading-tight flex-1">{product.name}</span>
                {product.brand && (
                  <Badge variant="secondary" className="shrink-0">
                    {product.brand}
                  </Badge>
                )}
              </div>
            </Field>

            <Field>
              <FieldLabel>PIC</FieldLabel>
              {product.picName && (
                <Badge variant="outline" className="max-w-fit">
                  {product.picName}
                </Badge>
              )}
            </Field>

            <Separator className="my-4" />

            <Field>
              <FieldLabel>Shopee Link</FieldLabel>
              <div className="flex items-center justify-between gap-2">
                <a
                  href={product.shopeeLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 p-2 text-xs bg-muted/40 rounded-md truncate hover:bg-muted/60 transition-colors border border-transparent hover:border-border"
                >
                  {product.shopeeLink}
                </a>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => copyToClipboard(product.shopeeLink, 'Shopee link')}
                  className="h-9 px-3 shrink-0"
                >
                  <Copy className="h-3.5 w-3.5 mr-1.5" />
                  Salin
                </Button>
              </div>
            </Field>

            {product.tiktokLink && (
              <>
                <Separator className="my-4" />
                <Field>
                  <FieldLabel>TikTok Link</FieldLabel>
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href={product.tiktokLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 p-2 text-xs bg-muted/40 rounded-md truncate hover:bg-muted/60 transition-colors border border-transparent hover:border-border"
                    >
                      {product.tiktokLink}
                    </a>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => copyToClipboard(product.tiktokLink!, 'TikTok link')}
                      className="h-9 px-3 shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5 mr-1.5" />
                      Salin
                    </Button>
                  </div>
                </Field>
              </>
            )}

            <Separator className="my-4" />

            <Field>
              <FieldLabel>Created At</FieldLabel>
              <p className="text-sm leading-relaxed">
                {new Date(product.createdAt).toLocaleDateString('id-ID', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </p>
            </Field>
          </FieldGroup>

          {/* Actions Buttons */}
          <div className="pt-6 border-t space-y-2 mt-4">
            <Button className="w-full gap-2 h-10">
              <Pencil className="h-4 w-4" />
              <span>Edit Produk</span>
            </Button>
            <Button
              variant="destructive"
              className="w-full gap-2 h-10"
              onClick={() => {
                toast.warning('Fitur hapus akan ditambahkan di sini')
              }}
            >
              <Trash2 className="h-4 w-4" />
              <span>Hapus Produk</span>
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
