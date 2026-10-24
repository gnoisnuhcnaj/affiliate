'use client'

import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { DiscussionFollower } from '@/lib/freelance-types'

export function DiscussionFollowers({ followers = [] }: { followers?: DiscussionFollower[] }) {
  if (!followers.length) return <span className="text-muted-foreground">—</span>
  return <Popover><PopoverTrigger asChild><Button type="button" variant="ghost" className="h-auto p-1" aria-label={`${followers.length} pengikut diskusi`} onClick={event => event.stopPropagation()}><AvatarGroup>{followers.slice(0, 3).map(person => <Avatar key={`${person.kind}:${person.id}`}><AvatarFallback>{person.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('')}</AvatarFallback></Avatar>)}{followers.length > 3 && <AvatarGroupCount>+{followers.length - 3}</AvatarGroupCount>}</AvatarGroup></Button></PopoverTrigger><PopoverContent className="max-h-72 overflow-y-auto"><p className="mb-3 text-sm font-semibold">Pengikut Diskusi</p><div className="flex flex-col gap-3">{followers.map(person => <div key={`${person.kind}:${person.id}`} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 break-words">{person.name}</span><span className="text-xs text-muted-foreground">{person.kind === 'staff' ? 'Staff' : 'Creator'}</span></div>)}</div></PopoverContent></Popover>
}
