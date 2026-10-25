import { describe, expect, it } from 'vitest'
import { reconcileImportStatus, type CreatorSpaceMediaStatus } from '@/lib/creator-space-import-types'

describe('import snapshot reconciliation within the same source revision', () => {
  const ready: CreatorSpaceMediaStatus = { status: 'ready', attemptId: 'new-attempt', kind: 'photo', previewUrl: '/photos/staging/new.jpg' }
  it('preserves confirmed media against an older failed attempt arriving late', () => {
    expect(reconcileImportStatus(ready, { status: 'failed', attemptId: 'old-attempt' })).toBe(ready)
    expect(reconcileImportStatus(ready, { status: 'importing', attemptId: 'new-attempt' })).toBe(ready)
    expect(reconcileImportStatus(ready, { status: 'idle' })).toBe(ready)
  })
  it('never hides a stale version or registration confirmation', () => {
    const stale: CreatorSpaceMediaStatus = { status: 'stale', attemptId: 'new-attempt' }
    expect(reconcileImportStatus(ready, stale)).toBe(stale)
    const completed: CreatorSpaceMediaStatus = { status: 'completed', contentId: 'content' }
    expect(reconcileImportStatus(ready, completed)).toBe(completed)
    expect(reconcileImportStatus(completed, ready)).toBe(completed)
  })
  it('accepts a new retry while a previous attempt failed', () => {
    const importing: CreatorSpaceMediaStatus = { status: 'importing', attemptId: 'new-attempt' }
    expect(reconcileImportStatus({ status: 'failed', attemptId: 'old-attempt' }, importing)).toBe(importing)
  })
})
