import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Layout regression guard.
 *
 * The product drawer is only as wide as the 9:16 carousel card (<=480px). A
 * filled affiliate row packs a long link plus three actions (Salin / Ganti /
 * Hapus) into one flex row. Without wrapping, the actions keep their natural
 * width, the link absorbs the rest, and the LAST button is clipped out of view
 * — which is exactly how "Hapus" appeared to be missing entirely.
 *
 * Rendering this needs a DOM + component renderer; asserting the layout
 * contract from the source keeps the guard without adding test dependencies.
 */
const SOURCE = readFileSync(
  new URL('../components/affiliate-link-section.tsx', import.meta.url),
  'utf8',
)

describe('baris link afiliasi', () => {
  it('membungkus aksi agar tidak terpotong di drawer sempit', () => {
    // The row holding the link + actions must be allowed to wrap.
    expect(SOURCE).toMatch(/<div className="flex flex-wrap items-center gap-2">/)
  })

  it('link mengalah saat ruang sempit, bukan mendorong tombol keluar', () => {
    // flex-1 + min-w-0 lets the link shrink; basis-full puts it on its own row
    // below the `sm` breakpoint where the drawer is narrowest.
    expect(SOURCE).toMatch(/min-w-0 flex-1 basis-full truncate/)
  })

  it('tetap menyediakan aksi Hapus pada baris terisi', () => {
    expect(SOURCE).toMatch(/onClick=\{\(\) => setDeletingPlatform\(platform\)\}/)
  })

  it('Hapus memakai AlertDialog, bukan window.confirm', () => {
    expect(SOURCE).toMatch(/<AlertDialog open=\{!!deletingPlatform\}/)
    expect(SOURCE).not.toMatch(/window\.confirm/)
  })

  it('konfirmasi menyebut efek penghapusan, bukan sekadar "yakin?"', () => {
    // The consequence is the point: comments fall back to the catalog link.
    expect(SOURCE).toMatch(/memakai link katalog langsung/)
  })

  it('baris kosong juga bisa membungkus', () => {
    expect(SOURCE).toMatch(/flex flex-wrap items-center justify-between gap-2/)
  })
})
