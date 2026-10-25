/** Persisted identity formats must remain compatible with existing messages and receipts. */
export type DiscussionPrincipalKind = 'staff' | 'creator'
export function storedDiscussionKind(kind: DiscussionPrincipalKind): 'staff' | 'freelancer' { return kind === 'creator' ? 'freelancer' : 'staff' }
export function discussionPrincipalKey(kind: DiscussionPrincipalKind, id: string): string { return `${storedDiscussionKind(kind)}:${id}` }
export function canonicalDiscussionKind(kind: string): DiscussionPrincipalKind {
  if (kind === 'staff') return 'staff'
  if (kind === 'freelancer') return 'creator'
  throw new Error('Identitas diskusi tidak valid')
}
