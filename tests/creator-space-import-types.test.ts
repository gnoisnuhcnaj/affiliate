import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stagedMediaSnapshot } from '@/lib/creator-space-import-types'

describe('staged media contract', () => {
  const base = { format: 'staged-media-v1', revision: 2, sourceRevisionId: 'revision', creatorId: 'creator' }
  it('rejects legacy and malformed snapshots', () => {
    expect(stagedMediaSnapshot({ revision: 2 })).toBeNull()
    expect(stagedMediaSnapshot({ ...base, media: { kind: 'video', mime: 'image/jpeg', extension: 'jpg', size: 100 } })).toBeNull()
    expect(stagedMediaSnapshot({ ...base, media: { kind: 'photo', mime: 'image/jpeg', extension: 'jpg', size: 11 * 1024 * 1024 } })).toBeNull()
    expect(stagedMediaSnapshot({ ...base, media: { kind: 'photo', mime: 'image/jpeg', extension: 'jpg', size: 100 } })?.media?.kind).toBe('photo')
  })
  it('keeps upload and registration separate in the shared form', () => {
    const source = readFileSync(new URL('../components/content-upload-sheet.tsx', import.meta.url), 'utf8')
    expect(source).toContain('Mulai Upload')
    expect(source).toContain('Simpan Register')
    expect(source).toContain('attemptId: importMedia.attemptId')
    expect(source).toContain("media: creatorSpaceSource ? importMedia.status === 'ready' : queue.length > 0")
    expect(source).toContain('return () => { cancelled = true; if (timer) clearTimeout(timer) }')
    expect(source).toContain('polls < 100')
    expect(source).not.toContain("creatorSpaceSource ? '' : ' lg:pl-[10.25rem]'")
    expect(source).toContain('data-slot="import-media-preview"')
    expect(source).toContain("items={importMedia.status === 'ready' ? [{ url: importMedia.previewUrl, kind: importMedia.kind }] : []}")
    expect(source).not.toContain('min-h-0 w-full flex-1 overflow-hidden rounded-xl')
  })
})
