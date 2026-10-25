import { describe, expect, it } from 'vitest'
import { canonicalDiscussionKind, discussionPrincipalKey, storedDiscussionKind } from '@/lib/creator-space-storage'

describe('persisted discussion identity compatibility', () => {
  it('keeps existing Creator receipt and message keys stable', () => {
    expect(discussionPrincipalKey('creator', 'profile')).toBe('freelancer:profile')
    expect(storedDiscussionKind('creator')).toBe('freelancer')
    expect(canonicalDiscussionKind('freelancer')).toBe('creator')
    expect(discussionPrincipalKey('staff', 'profile')).toBe('staff:profile')
    expect(() => canonicalDiscussionKind('unknown')).toThrow()
  })
})
