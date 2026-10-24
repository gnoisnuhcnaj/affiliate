import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filename = path.join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(filename)
    return /\.(ts|tsx|mjs)$/.test(filename) ? [filename] : []
  })
}

describe('Content internal naming', () => {
  it('uses Content exports without retaining obsolete module files', () => {
    const grid = readFileSync(path.join(root, 'components/content-grid.tsx'), 'utf8')
    expect(grid).toContain('export interface ContentItem')
    expect(grid).toContain('export function ContentGrid(')
    expect(grid).toContain('export function ContentCardMedia(')
    expect(existsSync(path.join(root, 'components/gallery-grid.tsx'))).toBe(false)
    expect(existsSync(path.join(root, 'components/gallery-upload-sheet.tsx'))).toBe(false)
  })
  it('updates every runtime consumer without renaming product gallery or API contracts', () => {
    for (const directory of ['app', 'components', 'lib', 'scripts']) {
      for (const filename of sourceFiles(path.join(root, directory))) {
        expect(readFileSync(filename, 'utf8'), path.relative(root, filename)).not.toMatch(/gallery-upload-sheet|gallery-grid|\bGalleryGrid\b|\bGalleryCardMedia\b|\bGalleryPhoto(?:Like)?\b/)
      }
    }
    expect(readFileSync(path.join(root, 'components/product-gallery.tsx'), 'utf8')).toContain('export function ProductGallery(')
    expect(readFileSync(path.join(root, 'components/content-upload-sheet.tsx'), 'utf8')).toContain("postFormWithProgress('/api/contents'")
  })
})
