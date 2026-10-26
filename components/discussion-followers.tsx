'use client'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/reui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { DiscussionFollower, DiscussionUnreadAuthor } from '@/lib/creator-space-types'

export function DiscussionFollowers({ followers = [], unread = [], onOpenDiscussion }: { followers?: DiscussionFollower[]; unread?: DiscussionUnreadAuthor[]; onOpenDiscussion?: (revisionId: string) => void }) {
  const people = [...followers, ...unread.filter(author => !followers.some(person => person.kind === author.kind && person.id === author.id))]
  if (!people.length) return <span className="text-muted-foreground">—</span>
  return <div className="flex min-w-0 items-start justify-between gap-4" data-slot="discussion-team">{(['creator', 'staff'] as const).map(kind => <div key={kind} className="flex min-w-0 flex-wrap items-start gap-2" data-team-side={kind === 'creator' ? 'creator' : 'staff'}>{people.filter(person => person.kind === kind).map(person => {
    const messages = unread.find(author => author.kind === person.kind && author.id === person.id)
    const following = followers.some(follower => follower.kind === person.kind && follower.id === person.id)
    const avatar = <Avatar><AvatarFallback>{person.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('')}</AvatarFallback></Avatar>
    return <div key={`${person.kind}:${person.id}`} className="relative shrink-0 pt-2 pr-2">
      {messages && <Button type="button" variant="ghost" size="sm" className="absolute top-0 right-0 z-10 h-auto rounded-full p-0 hover:bg-transparent dark:hover:bg-transparent" aria-label={`${messages.count} pesan baru dari ${person.name}`} onClick={event => { event.stopPropagation(); onOpenDiscussion?.(messages.firstUnreadRevisionId) }}><Badge variant="destructive" radius="full" className="border-2 border-background">{messages.count}</Badge></Button>}
      <Popover><PopoverTrigger asChild><Button type="button" variant="ghost" className="h-auto rounded-full p-0 hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent" aria-label={messages ? `Buka diskusi ${person.name}, ${messages.count} pesan baru` : `Lihat ${person.name}`} onClick={event => { event.stopPropagation(); if (messages) onOpenDiscussion?.(messages.firstUnreadRevisionId) }}>{avatar}</Button></PopoverTrigger><PopoverContent className="w-60 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"><p className="break-words text-sm font-medium">{person.name}</p><p className="text-xs text-muted-foreground">{person.kind === 'creator' ? 'Creator' : 'Staff'} · {following ? 'Pengikut diskusi' : 'Pengirim pesan'}</p></PopoverContent></Popover>
    </div>
  })}</div>)}</div>
}
