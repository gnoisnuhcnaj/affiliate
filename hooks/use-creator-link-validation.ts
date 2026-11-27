'use client'

import { useEffect, useRef, useState } from 'react'
import { canonicalDriveFileUrl } from '@/lib/creator-space-types'
import type { CreatorSpaceMediaFormat } from '@/lib/creator-space-media-links'

export type LinkValidation = { status: 'idle' | 'checking' | 'valid' | 'error'; error?: string; kind?: 'photo' | 'video' }
type Job = { controller: AbortController; timer: ReturnType<typeof setTimeout> }
export function useCreatorLinkValidation(links: string[], format: CreatorSpaceMediaFormat | 'auto', submissionId?: string) {
  const [results, setResults] = useState<Record<string, LinkValidation>>({})
  const jobs = useRef(new Map<string, Job>())
  const fingerprint = JSON.stringify([links, format, submissionId])
  const seen = new Set<string>()
  const entries = links.map(link => {
    if (!link.trim()) return { key: null, url: null, local: { status: 'idle' } as LinkValidation }
    try {
      const url = canonicalDriveFileUrl(link)
      if (seen.has(url)) return { key: null, url: null, local: { status: 'error', error: 'File ini sudah dipakai pada slide sebelumnya.' } as LinkValidation }
      seen.add(url)
      return { key: JSON.stringify([url, format, submissionId]), url, local: null }
    } catch { return { key: null, url: null, local: { status: 'error', error: 'Gunakan link file Google Drive publik, bukan folder.' } as LinkValidation } }
  })
  useEffect(() => {
    const active = new Set(entries.flatMap(entry => entry.key ? [entry.key] : []))
    for (const [key, job] of jobs.current) {
      if (active.has(key)) continue
      clearTimeout(job.timer); job.controller.abort(); jobs.current.delete(key)
    }
    // Drop removed sources: reintroducing an edited URL must validate it afresh.
    setResults(previous => Object.keys(previous).some(key => !active.has(key)) ? Object.fromEntries(Object.entries(previous).filter(([key]) => active.has(key))) : previous)
    for (const { key, url } of entries) {
      if (!key || !url || results[key] || jobs.current.has(key)) continue
      const controller = new AbortController()
      const timer = setTimeout(async () => {
        let state: LinkValidation
        try {
          const response = await fetch('/api/creator-space/submissions/validate-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, format, ...(submissionId ? { submissionId } : {}) }), signal: controller.signal })
          const body: { ok?: boolean; error?: string; kind?: 'photo' | 'video' } = await response.json()
          state = response.ok && body.ok === true ? { status: 'valid', kind: body.kind } : { status: 'error', error: body.error ?? 'Link belum dapat diperiksa.' }
        } catch { state = { status: 'error', error: 'Link belum dapat diperiksa.' } }
        if (controller.signal.aborted) return
        jobs.current.delete(key)
        setResults(previous => ({ ...previous, [key]: state }))
      }, 700)
      jobs.current.set(key, { controller, timer })
    }
  // Each source has its own timer/request; changing siblings must not restart it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint])
  useEffect(() => {
    const current = jobs.current
    return () => { for (const job of current.values()) { clearTimeout(job.timer); job.controller.abort() } current.clear() }
  }, [])
  const states: LinkValidation[] = entries.map(entry => entry.local ?? results[entry.key!] ?? { status: 'checking' })
  return { states, allValid: states.length > 0 && states.every(state => state.status === 'valid') }
}
