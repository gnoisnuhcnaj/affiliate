import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(new URL(`../components/${file}`, import.meta.url), 'utf8')

describe('Team ReUI data grids', () => {
  for (const file of ['team-panel.tsx', 'creator-portal-management-panel.tsx']) {
    it(`${file} reuses native column headers and the installed grid composition`, () => {
      const source = read(file)
      expect(source).toContain('features: dataGridFeatures')
      expect(source).toContain('ColumnDef<DataGridFeatures,')
      expect(source).toContain('<DataGridColumnHeader title="Status" column={column} visibility />')
      expect(source).toContain("width: 'fixed', columnsResizable: true, columnsMovable: true, columnsVisibility: true")
      expect(source).toContain('<DataGridScrollArea orientation="horizontal"><DataGridTable /></DataGridScrollArea>')
      expect(source).not.toContain("from '@/components/ui/table'")
      expect(source).toContain('manualPagination: true, autoResetPageIndex: false')
      expect(source).toContain('isLoading=')
      expect(source).toContain('Coba lagi')
      expect(source.indexOf("id: 'status'")).toBeLessThan(source.indexOf("id: 'name'"))
      expect(source).toContain('AccountRowActions')
      expect(source).toContain('InvitationManagementPanel')
    })

    it(`${file} clears stale account data on access denial`, () => {
      const source = read(file)
      expect(source).toMatch(/\.status === 401 \|\| \w+\.status === 403/)
      expect(source).toContain('setAccountManagement(null)')
      expect(source).toContain('setEditing(null)')
    })
  }
})
