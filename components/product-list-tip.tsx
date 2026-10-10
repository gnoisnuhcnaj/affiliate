'use client'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { ReactNode } from 'react'

/**
 * Hover anywhere in the cell to see the whole product set as a list.
 *
 * Two columns answer the same question in different shapes: the Content table
 * shows the PRIMARY product with a `+N` badge, and the Uploaded table's cart
 * column stacks the names that are in the TikTok cart. Both hide products
 * behind either a count or a clipped stack, and in both the answer is "which
 * ones" — a badge says how many and nothing about which.
 *
 * Numbered, because the order is meaning (ADR-0008): position 1 is the PRIMARY
 * product, the one the caption's `{produk}` resolves to, so a reader has to be
 * able to see which product is being demoted to second place.
 *
 * Gated on `products.length > 1`. With a single product the cell already shows
 * everything there is, and a tooltip there reveals nothing — and a table where
 * every row pops a tooltip teaches people to ignore them, which is exactly when
 * a real one stops working.
 *
 * ONE tooltip per cell, never nested: when this is active the cell must not
 * also wrap its text in a truncation tooltip, or the two compete for the same
 * hover. Callers drop the truncation tooltip when this one is on, which costs
 * nothing — the full primary-product name is item 1 of this list.
 */
export function ProductListTip({
  products,
  children,
}: {
  /**
   * Either shape the two callers carry. The Content table has full product
   * refs (`LibraryProductRef`: brand + productName); the cart column has the
   * lighter `{ id, name }` the Unggahan payload ships. Accepting both keeps
   * this a rendering concern instead of making each caller reshape its own data
   * into a common type just to show a tooltip.
   */
  products: { brand?: string; productName?: string; name?: string }[]
  children: ReactNode
}) {
  if (products.length < 2) return <>{children}</>

  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="max-w-sm">
        <ul className="flex flex-col gap-1">
          {products.map((product, index) => (
            <li key={`${product.productName ?? product.name}-${index}`} className="flex gap-1.5">
              <span className="text-muted-foreground shrink-0 tabular-nums">{index + 1}.</span>
              <span className="min-w-0 break-words">
                {[product.brand, product.productName ?? product.name]
                  .filter((s): s is string => !!s)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </span>
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  )
}