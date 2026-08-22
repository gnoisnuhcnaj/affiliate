'use client'

import { motion } from 'motion/react'
import { Eye } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { ProductDetailSheet } from './product-detail-sheet'
import { useState } from 'react'

export interface ProductForGallery {
  id: string
  brand: string
  name: string
  photoFilename?: string | null
  shopeeLink: string
  tiktokLink?: string | null
  picName?: string | null
  createdAt: string
}

export function ProductGallery({ products }: { products: ProductForGallery[] }) {
  const [selectedProduct, setSelectedProduct] = useState<ProductForGallery | null>(null)

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {products.map((product) => (
          <motion.button
            key={product.id}
            onClick={() => setSelectedProduct(product)}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3 }}
            className="group relative overflow-hidden rounded-lg border bg-card text-left"
          >
            {/* Product photo */}
            {product.photoFilename ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/photos/${product.photoFilename}`}
                  alt={`Product ${product.name}`}
                  className="aspect-[4/5] w-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                {/* Overlay gradient */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2">
                  <div className="flex items-end justify-between gap-2">
                    <span
                      className="font-semibold text-white drop-shadow-md truncate max-w-[70%]"
                      title={product.name}
                    >
                      {product.name}
                    </span>
                    {product.brand && (
                      <span className="text-xs font-medium text-white/90 uppercase tracking-wide drop-shadow-md whitespace-nowrap">
                        {product.brand}
                      </span>
                    )}
                  </div>
                </div>
              </>
            ) : (
              // Fallback card without image
              <Card className="h-[250px] flex flex-col items-center justify-center p-4 group-hover:bg-accent/50 transition-colors">
                <CardContent className="text-center">
                  <div className="mb-2 text-2xl font-bold text-muted-foreground">
                    {product.brand?.charAt(0).toUpperCase()}
                  </div>
                  <h3 className="font-semibold truncate" title={product.name}>
                    {product.name}
                  </h3>
                  {product.brand && (
                    <p className="text-xs text-muted-foreground mt-1">{product.brand}</p>
                  )}
                </CardContent>
              </Card>
            )}

            {/* View details overlay icon on hover */}
            {product.photoFilename && (
              <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
                <div className="bg-black/50 backdrop-blur-sm rounded-full p-2">
                  <Eye className="h-5 w-5 text-white" />
                </div>
              </div>
            )}
          </motion.button>
        ))}
      </div>

      {/* Product Detail Sheet */}
      <ProductDetailSheet
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
      />
    </>
  )
}
