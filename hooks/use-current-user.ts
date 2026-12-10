'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import type { PagePermissions } from '@/lib/pages'

export interface CurrentUser {
  id: string
  name: string
  type: string
  status?: string
  username: string | null
  role: 'admin' | 'editor' | 'viewer'
  /** Governed pages this member may open (lib/pages.ts). Null/undefined = all pages. */
  allowedPages?: string[] | null
  pagePermissions?: PagePermissions | null
  accountLevel?: 'founder' | 'admin' | 'user'
  /**
   * May edit a product's affiliate links (admin-granted). Present on the
   * /api/auth/identity payload because memberColumns includes it; absent means
   * "unknown" — never treat a missing value as permission.
   */
  canManageAffiliateLinks?: boolean
  canManageDeviceConnections?: boolean
}

interface IdentityResponse {
  member?: Omit<CurrentUser, 'username'> & { username?: string | null } | null
}

/**
 * One identity, shared by every consumer.
 *
 * The sidebar calls useCurrentUser() twice (nav filtering + footer avatar) and
 * the team panel calls it again. Each mount used to issue its own request and
 * keep its own `null` until it landed — so the avatar could still show the
 * fallback ("Livou" / "Mode terbuka (dev)") while the rest of the page already
 * had the user.
 *
 * useSyncExternalStore is the right primitive here: the cache is external
 * state that several components read, and subscribing (instead of setting
 * state from inside an effect) avoids a cascading render on every mount.
 */
interface IdentityState {
  user: CurrentUser | null
  loaded: boolean
}

// A single frozen instance for the initial/empty state. Both getSnapshot() and
// getServerSnapshot() must return a STABLE reference: returning a fresh object
// makes React see a new value on every call, which it reports as
// "The result of getServerSnapshot should be cached to avoid an infinite loop".
const EMPTY: IdentityState = Object.freeze({ user: null, loaded: false })

let state: IdentityState = EMPTY
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit(next: IdentityState): void {
  // Reuse the frozen empty instance so repeated clears keep one reference.
  state = next.user === null && !next.loaded ? EMPTY : next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): IdentityState {
  return state
}

/** Server-rendered markup has no user; the client fills it in after fetching. */
function getServerSnapshot(): IdentityState {
  return EMPTY
}

async function load(router: ReturnType<typeof useRouter>): Promise<void> {
  try {
    const res = await fetch('/api/auth/identity')
    if (res.status === 401) {
      // Archived member or expired session — kick them out on the next load.
      emit({ user: null, loaded: true })
      router.replace('/login')
      return
    }
    const data = (await res.json().catch(() => null)) as IdentityResponse | null
    emit({
      user: data?.member
        ? {
            ...data.member,
            username: data.member.username ?? null,
            allowedPages: data.member.allowedPages ?? null,
          }
        : null,
      loaded: true,
    })
  } catch {
    emit({ user: null, loaded: true })
  }
}

/**
 * The logged-in staff member (ADR-0010). Null when logged out, auth disabled
 * (dev), `enabled: false` (e.g. Creator portal realm), or the request failed.
 * `loading` is false once the shared request has settled, so consumers can tell
 * "no user" apart from "not fetched yet".
 */
export function useCurrentUser(options?: { enabled?: boolean }): { user: CurrentUser | null; loading: boolean } {
  const enabled = options?.enabled ?? true
  const router = useRouter()
  const { user, loaded } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const started = useRef(false)

  useEffect(() => {
    if (!enabled || loaded || started.current) return
    started.current = true
    inFlight ??= load(router).finally(() => {
      inFlight = null
    })
  }, [enabled, loaded, router])

  if (!enabled) return { user: null, loading: false }
  return { user, loading: !loaded }
}

/** Forget the cached identity so the next mount refetches. Call after login/logout. */
export function clearCurrentUserCache(): void {
  inFlight = null
  emit({ user: null, loaded: false })
}
