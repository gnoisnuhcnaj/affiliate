import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Guard for a real bug, kept after the feature it was written for was retired.
 *
 * The original bug: `ProductCarouselModal` accepted `showReportActions` but
 * never forwarded it to `CarouselBody`, so the body fell back to its own default
 * and Brand Product's List view got Quick Report beside the photo anyway. The
 * failure was invisible in review because every OTHER prop WAS forwarded — the
 * omission looked like the rest of the list. It only surfaced by reading the
 * live React fiber: the modal's props said false, the body's said nothing.
 *
 * `showReportActions` is gone now (Quick Report moved into the Workspace,
 * ADR-0028), so the specific assertion is retired — but the CLASS of bug it
 * caught is not, and it is exactly the kind that survives a refactor unnoticed.
 * So the guard now names the pass-through props that remain.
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

describe('penerusan prop ProductCarouselModal → CarouselBody', () => {
  it('setiap prop yang diterima modal ikut diteruskan — kecuali yang memang lokal', () => {
    // The omission was invisible because it sat among forwarded props. This
    // lists the pass-through ones explicitly so an added prop must either be
    // forwarded or be named here as intentionally local.
    const forwarded = ['products', 'initialIndex', 'onClose', 'onPhotoDeleted', 'overlay', 'renderDrawer']
    const body = carouseyBodyProps()
    for (const prop of forwarded) {
      expect(body).toMatch(new RegExp(`${prop}=\\{${prop}\\}`))
    }
  })

  it('tidak lagi meneruskan showReportActions — fiturnya sudah dipensiunkan', () => {
    // Quick Report and Auto Schedule moved out of the carousel into the
    // Workspace's right pane (ADR-0028). A leftover prop would be a switch that
    // does nothing, which is worse than no switch: it reads as a live control.
    expect(SOURCE).not.toMatch(/showReportActions/)
  })
})
