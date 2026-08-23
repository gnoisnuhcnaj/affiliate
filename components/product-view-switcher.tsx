'use client'

import { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ProductGallery } from '@/components/product-gallery'
import { ProductsList } from '@/components/products-list'

interface ProductForSwitcher {
  id: string
  brand: string
  name: string
  photoFilename?: string | null
  shopeeLink: string
  tiktokLink?: string | null
  picName?: string | null
  createdAt: string
}

interface ProductViewSwitcherProps {
  productsAll: ProductForSwitcher[]
  productsGallery: ProductForSwitcher[]
}

export default function ProductViewSwitcher({
  productsAll,
  productsGallery
}: ProductViewSwitcherProps) {
  const [activeTab, setActiveTab] = useState<'gallery' | 'table'>('gallery')

  return (
    <Tabs value={activeTab} onValueChange={(value) => {
      setActiveTab(value as 'gallery' | 'table')
    }} className="w-full">
      <TabsList className="grid w-[320px] grid-cols-2">
        <TabsTrigger value="gallery" className="flex items-center gap-2">
          {/* Album icon */}
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
            <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
            <circle cx="9" cy="9" r="2" />
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
          </svg>
          Album View
        </TabsTrigger>
        <TabsTrigger value="table" className="flex items-center gap-2">
          {/* List/Table icon */}
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
            <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
            <line x1="7" x2="17" y1="8" y2="8" />
            <line x1="7" x2="17" y1="12" y2="12" />
            <line x1="7" x2="12" y1="16" y2="16" />
          </svg>
          Table View
        </TabsTrigger>
      </TabsList>

      <TabsContent value="gallery" className="mt-4">
        <ProductGallery products={productsGallery} />
      </TabsContent>

      <TabsContent value="table" className="mt-4">
        <ProductsList products={productsAll} />
      </TabsContent>
    </Tabs>
  )
}
