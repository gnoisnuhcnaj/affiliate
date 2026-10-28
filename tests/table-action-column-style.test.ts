import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')

describe('consistent table overflow actions', () => {
  for (const file of ['creator-space-columns.tsx', 'products-list.tsx', 'unggahan-panel.tsx', 'content-table-view.tsx', 'account-registry-panel.tsx', 'team-panel.tsx', 'creator-portal-management-panel.tsx']) {
    it(`${file} keeps the overflow column compact and untitled`, () => {
      const source = read(file)
      const start = source.indexOf("id: 'actions'")
      expect(start).toBeGreaterThan(-1)
      const column = source.slice(start, start + 6000)
      expect(column).toMatch(/size:\s*48/)
      expect(column).toMatch(/minSize:\s*48/)
      expect(column).toMatch(/maxSize:\s*48/)
      expect(column).toMatch(/enableResizing:\s*false/)
      expect(column).toMatch(/header:\s*\(\)\s*=>\s*null/)
      expect(column).toContain('text-right')
      expect(column).toContain('px-2')
      expect(source).not.toMatch(/end:\s*\[\s*['"]actions['"]\s*\]/)
    })
  }
  for (const file of ['tag-registry-sheet.tsx', 'creator-registry-dialog.tsx', 'content-products-table.tsx']) {
    it(`${file} uses a 48px untitled overflow cell and vertical dots`, () => {
      const source = read(file)
      expect(source).toContain('MoreVertical')
      expect(source).toContain('w-12 min-w-12 max-w-12 px-2 text-right')
      expect(source).not.toMatch(/<TableHead[^>]*>Aksi<\/TableHead>/)
      expect(source).not.toMatch(/MoreHorizontal|<Ellipsis\s/)
    })
  }
  for (const file of ['account-row-actions.tsx', 'content-table-view.tsx', 'account-registry-panel.tsx']) {
    it(`${file} renders vertical overflow icons`, () => {
      expect(read(file)).toContain('MoreVertical')
      expect(read(file)).not.toContain('MoreHorizontal')
    })
  }
})
