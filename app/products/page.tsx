import { desc } from 'drizzle-orm'
import { NewProductDialog } from '@/components/new-product-dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { getDb } from '@/db'
import { photos, products } from '@/db/schema'
import { formatDateTime } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function ProductsPage() {
  const db = await getDb()
  const all = await db.select().from(products).orderBy(desc(products.createdAt))
  const photoRows = await db.select({ picName: photos.picName }).from(photos)
  const picOptions = [...new Set([...all.map((p) => p.picName), ...photoRows.map((p) => p.picName)])]
    .filter(Boolean)
    .sort()
  const brandOptions = [...new Set(all.map((p) => p.brand))].sort()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Produk</h2>
          <p className="text-sm text-muted-foreground">
            Registry produk brand — sumber data link affiliate saat foto masuk ke Gallery.
          </p>
        </div>
        <NewProductDialog picOptions={picOptions} brandOptions={brandOptions} />
      </div>

      {all.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada produk terdaftar. Daftarkan produk brand pertama Anda.</p>
      ) : (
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
              {all.map((product) => (
                <TableRow key={product.id}>
                  <TableCell>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/photos/${product.photoFilename}`}
                      alt={`${product.brand} ${product.name}`}
                      className="aspect-[4/5] w-14 rounded object-cover"
                    />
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
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
