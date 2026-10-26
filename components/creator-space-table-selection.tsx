'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { BorderTrail } from '@/components/core/border-trail'

type Bounds = { left: number; top: number; width: number; height: number; clipTop: number; clipBottom: number }

export function CreatorSpaceTableSelection({ selectedId, children }: { selectedId: string | null; children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [bounds, setBounds] = useState<Bounds | null>(null)
  const reduceMotion = useReducedMotion()
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let frame = 0
    const measure = () => {
      frame = 0
      const rows = [...root.querySelectorAll<HTMLTableRowElement>('tr[data-row-id]')]
      const row = rows.find((node) => node.dataset.rowId === selectedId)
      for (const node of rows) node.toggleAttribute('data-creator-space-selected', node === row)
      let next: Bounds | null = null
      if (row) {
        const viewport = row.closest('[data-slot="scroll-area-viewport"]')
        const header = root.querySelector('thead')
        const host = root.getBoundingClientRect(), rect = row.getBoundingClientRect(), view = viewport?.getBoundingClientRect() ?? host
        const visibleTop = Math.max(view.top, header?.getBoundingClientRect().bottom ?? view.top)
        if (rect.bottom > visibleTop && rect.top < view.bottom) next = { left: rect.left - host.left, top: rect.top - host.top, width: rect.width, height: rect.height, clipTop: Math.max(0, visibleTop - rect.top), clipBottom: Math.max(0, rect.bottom - view.bottom) }
      }
      setBounds((before) => JSON.stringify(before) === JSON.stringify(next) ? before : next)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const resize = new ResizeObserver(schedule)
    resize.observe(root)
    const content = root.firstElementChild
    if (content) resize.observe(content)
    const mutations = new MutationObserver(schedule)
    if (content) mutations.observe(content, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-row-id'] })
    root.addEventListener('scroll', schedule, true)
    schedule()
    return () => { cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect(); root.removeEventListener('scroll', schedule, true) }
  }, [selectedId])
  return <div ref={rootRef} className="relative isolate flex min-h-0 flex-1 flex-col overflow-hidden">
    {children}
    {bounds && <div aria-hidden="true" className="pointer-events-none absolute z-40 rounded-sm" style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height, clipPath: `inset(${bounds.clipTop}px 0 ${bounds.clipBottom}px 0)` }}>
      {reduceMotion ? <div className="absolute inset-0 rounded-[inherit] border-2 border-blue-500" /> : <BorderTrail key={selectedId} size={120} transition={{ type: 'tween', repeat: Infinity, duration: 8, ease: 'linear' }} className="from-blue-200 via-blue-500 to-blue-200 dark:from-blue-400 dark:via-blue-500 dark:to-blue-700" />}
    </div>}
  </div>
}
