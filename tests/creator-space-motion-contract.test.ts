import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cn } from '@/lib/utils'

const readComponent = (name: string) => readFileSync(new URL(`../components/${name}`, import.meta.url), 'utf8')

describe('Creator Space motion scopes', () => {
  it('places reduced-motion animation overrides on each portal content call site', () => {
    const portal = readComponent('creator-space-portal.tsx')
    const review = readComponent('creator-space-review-panel.tsx')
    const preview = readComponent('creator-space-development-preview.tsx')
    const followers = readComponent('discussion-followers.tsx')
    const upload = readComponent('content-upload-sheet.tsx')
    const motionOverride = 'motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none'

    expect(portal).toMatch(/<DialogContent\b[^>]*className=\{cn\('[^']*motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none',/)
    expect(portal).toContain(`p-6 ${motionOverride} sm:max-w-3xl`)
    expect(review).toContain(`<DialogContent className="${motionOverride}">`)
    expect(review).toContain(`<AlertDialogContent className="${motionOverride}">`)
    expect(review).toContain(`p-6 ${motionOverride} sm:max-w-3xl`)
    expect(preview).toContain(`p-6 ${motionOverride} sm:max-w-3xl`)
    expect(followers).toContain(`<PopoverContent className="w-60 ${motionOverride}">`)
    expect(upload).toContain(`creatorSpaceSource ? '${motionOverride}' : ''`)
  })

  it('narrows only the Creator Space version-tab transition after Tailwind merge', () => {
    const workspace = readComponent('creator-space-workspace.tsx')
    const primitive = readFileSync(new URL('../components/ui/tabs.tsx', import.meta.url), 'utf8')
    const merged = cn('relative inline-flex transition-all', 'relative overflow-hidden transition-colors')

    expect(workspace).toContain('className="relative overflow-hidden transition-colors"')
    expect(primitive).toContain('text-foreground/60 transition-all')
    expect(merged).toContain('transition-colors')
    expect(merged).not.toContain('transition-all')
    expect(merged).not.toContain('transition-transform')
  })

  it('preserves the Creator Space BorderTrail callers and shared implementation', () => {
    const workspace = readComponent('creator-space-workspace.tsx')
    const selection = readComponent('creator-space-table-selection.tsx')
    const trail = readFileSync(new URL('../components/core/border-trail.tsx', import.meta.url), 'utf8')

    expect(workspace).toContain('<BorderTrail size={36} className="from-blue-200 via-blue-500 to-blue-200 dark:from-blue-400 dark:via-blue-500 dark:to-blue-700" />')
    expect(workspace).toContain('<span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-blue-500" />')
    expect(selection).toContain('<BorderTrail key={selectedId} size={120} transition={{ type: \'tween\', repeat: Infinity, duration: 8, ease: \'linear\' }} className="from-blue-200 via-blue-500 to-blue-200 dark:from-blue-400 dark:via-blue-500 dark:to-blue-700" />')
    expect(selection).toContain('<div className="absolute inset-0 rounded-[inherit] border-2 border-blue-500" />')
    expect(trail).toContain("const baseTransition: Transition = { repeat: Infinity, duration: 5, ease: 'linear' }")
    expect(trail).toContain('border-2 border-transparent [mask-clip:padding-box,border-box]')
    expect(trail).toContain('width: size,')
    expect(trail).toContain("offsetPath: `rect(0 auto auto 0 round ${size}px)`,")
    expect(trail).toContain("animate={{ offsetDistance: '100%' }}")
    expect(trail).toContain('transition={{ ...baseTransition, ...transition, delay: transition?.delay ?? delay }}')
  })
})
