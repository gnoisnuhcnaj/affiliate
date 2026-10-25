import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
const source = readFileSync(new URL('../components/creator-space-workspace.tsx', import.meta.url), 'utf8')
describe('discussion review and revision toolbar', () => {
  it('places actions above the composer and retains role/status/version gates', () => {
    expect(source).toContain('data-slot="discussion-actions"')
    expect(source).toContain("onReview && selected.status === 'need_review' && revision.sequence === selected.latestSequence")
    expect(source).toContain("onRevise && selected.status === 'rejected'")
    expect(source.indexOf('data-slot="discussion-actions"')).toBeLessThan(source.indexOf('<InputGroup className='))
    expect(source).toContain("onReview(selected, 'approved')")
    expect(source).toContain("onReview(selected, 'rejected')")
    expect(source).toContain('onRevise(selected)')
    expect(source).not.toContain('DropdownMenu')
    expect(source).not.toMatch(/\bLinkIcon\b/)
  })
})
