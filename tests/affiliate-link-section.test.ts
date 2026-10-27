import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Layout regression guard.
 *
 * The product drawer is only as wide as the 9:16 carousel card (<=480px). A
 * filled affiliate row packs a long link plus its actions (Salin / Ganti) into
 * one flex row. Without wrapping, the actions keep their natural width, the
 * link absorbs the rest, and the LAST button is clipped out of view.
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

  it('TIDAK menyediakan aksi Hapus — link hanya bisa diisi atau diganti', () => {
    // Hapus dihilangkan total: untuk peran apa pun. Tidak ada tombol, tidak ada
    // AlertDialog konfirmasi, tidak ada pemanggil DELETE endpoint dari drawer.
    expect(SOURCE).not.toMatch(/setDeletingPlatform/)
    expect(SOURCE).not.toMatch(/deleteLink/)
    expect(SOURCE).not.toMatch(/method: 'DELETE'/)
    expect(SOURCE).not.toMatch(/from '@\/components\/ui\/alert-dialog'/)
  })

  /**
   * The drawer is the MAIN place affiliate links get filled in, yet it was the
   * one surface left ungated while the register form and the list's Aksi button
   * were already gated — so an editor without the flag still saw Ganti/Hapus
   * and only hit 403 on submit. These assertions tie the mutating actions to
   * the same predicate the server gate enforces.
   */
  describe('aksi mutasi terikat pada hak', () => {
    it('memakai predikat yang sama dengan gate server', () => {
      expect(SOURCE).toContain("import { canEditAffiliateLinks, hasPagePermission } from '@/lib/pages'")
      expect(SOURCE).toContain('const canManage = currentUser !== null &&')
      expect(SOURCE).toContain("hasPagePermission(currentUser, '/brand-product', 'edit')")
      expect(SOURCE).toContain('canEditAffiliateLinks(currentUser)')
    })

    it('Tambah dan Ganti berada di balik canManage', () => {
      // Setiap aksi yang menulis harus kondisional: {canManage && (...)}
      expect(SOURCE).toMatch(
        /\{canManage && \(\s*\n\s*<Button size="sm" variant="outline" onClick=\{\(\) => startEdit\(platform\)\}>/,
      )
      expect(SOURCE).toMatch(
        /\{canManage && \(\s*\n\s*<Button size="sm" variant="ghost" onClick=\{\(\) => startEdit\(platform\)\}>/,
      )
    })

    it('Salin tetap tersedia untuk semua — ia hanya menyalin', () => {
      // Salin sits OUTSIDE the canManage blocks on purpose: it changes nothing.
      expect(SOURCE).toMatch(
        /<Button size="sm" variant="ghost" onClick=\{\(\) => void copyToClipboard\(row\.link, linkLabel\)\}>/,
      )
      expect(SOURCE).toMatch(/Salin stays available to everyone/)
    })
  })

  it('hanya merender affiliate Shopee dan mengganti field tanpa akses dengan keterangan', () => {
    expect(SOURCE).not.toContain("renderPlatform('tiktok')")
    expect(SOURCE).toContain("canManage ? renderPlatform('shopee')")
    expect(SOURCE).toContain('Hanya bisa diisi oleh staff yang memiliki akses.')
  })

  it('tidak memakai window.confirm untuk konfirmasi apa pun', () => {
    // Aturan repo: konfirmasi destruktif memakai AlertDialog. Tidak ada lagi
    // aksi destruktif di sini, tetapi window.confirm tidak boleh muncul kembali.
    expect(SOURCE).not.toMatch(/window\.confirm/)
  })

  it('baris kosong juga bisa membungkus', () => {
    expect(SOURCE).toMatch(/flex flex-wrap items-center justify-between gap-2/)
  })
})
