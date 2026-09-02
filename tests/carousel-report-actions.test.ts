import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Guard for a real bug: `ProductCarouselModal` accepted `showReportActions`
 * but never forwarded it to `CarouselBody`, so the body fell back to its own
 * default (true). Brand Product's List view passed `false` and still got
 * Quick Report + Auto Schedule beside the photo.
 *
 * The failure was invisible in review because every OTHER prop is forwarded —
 * the omission looked like the rest of the list. It only surfaced by reading
 * the live React fiber: the modal's props said false, the body's said nothing.
 *
 * Rendering this needs a DOM + component renderer; asserting the forwarding
 * contract from the source keeps the guard without adding test dependencies.
 */
const SOURCE = readFileSync(
  new URL('../components/product-carousel-modal.tsx', import.meta.url),
  'utf8',
)

/** Everything between `<CarouselBody` and its closing `/>`. */
function carouseyBodyProps(): string {
  const at = SOURCE.indexOf('<CarouselBody')
  if (at === -1) throw new Error('<CarouselBody tidak ditemukan')
  const end = SOURCE.indexOf('/>', at)
  return SOURCE.slice(at, end)
}

describe('penerusan showReportActions', () => {
  it('ProductCarouselModal MENERIMA prop-nya', () => {
    const start = SOURCE.indexOf('export function ProductCarouselModal({')
    const end = SOURCE.indexOf('}: ProductCarouselModalProps)', start)
    const signature = SOURCE.slice(start, end)
    expect(signature).toMatch(/showReportActions,/)
  })

  it('dan MENERUSKANNYA ke CarouselBody', () => {
    expect(carouseyBodyProps()).toMatch(/showReportActions=\{showReportActions\}/)
  })

  it('setiap prop yang diterima modal ikut diteruskan — kecuali yang memang lokal', () => {
    // The omission was invisible because it sat among forwarded props. This
    // lists the pass-through ones explicitly so an added prop must either be
    // forwarded or be named here as intentionally local.
    const forwarded = ['products', 'initialIndex', 'onClose', 'onPhotoDeleted', 'overlay', 'renderDrawer', 'showReportActions']
    const body = carouseyBodyProps()
    for (const prop of forwarded) {
      expect(body).toMatch(new RegExp(`${prop}=\\{${prop}\\}`))
    }
  })
})

describe('siapa yang menyembunyikan Quick Report', () => {
  it('List view Brand Product mengirim false', () => {
    const list = readFileSync(new URL('../components/products-list.tsx', import.meta.url), 'utf8')
    expect(list).toMatch(/showReportActions=\{false\}/)
  })

  it('Gallery view Brand Product mengirim false', () => {
    const gallery = readFileSync(new URL('../components/product-gallery.tsx', import.meta.url), 'utf8')
    expect(gallery).toMatch(/showReportActions=\{false\}/)
  })

  it('halaman Content TIDAK mengirimnya — ia butuh default true', () => {
    // Quick Report is a Content-page concept. If a caller ever passes false
    // here, reporting an upload breaks.
    const content = readFileSync(new URL('../components/content-table-view.tsx', import.meta.url), 'utf8')
    expect(content).not.toMatch(/showReportActions/)
  })
})
