'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

export interface CurrentUser {
  id: string
  name: string
  type: string
  status?: string
  username: string | null
  role: 'admin' | 'editor' | 'viewer'
  /** Governed pages this member may open (lib/pages.ts). Null/undefined = all pages. */
  allowedPages?: string[] | null
}

interface IdentityResponse {
  member?: Omit<CurrentUser, 'username'> & { username?: string | null } | null
}

/**
 * The logged-in staff member (ADR-0010), fetched once from
 * GET /api/auth/identity. Null when logged out / auth disabled (dev) / error.
 * A 401 (archived member, expired session) redirects to /login so revoked
 * staff are kicked out on their next page load.
 */
export function useCurrentUser(): { user: CurrentUser | null; loading: boolean } {
  const router = useRouter()
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await fetch('/api/auth/identity')
        if (res.status === 401) {
          if (alive) {
            setUser(null)
            router.replace('/login')
          }
          return
        }
        const data = (await res.json().catch(() => null)) as IdentityResponse | null
        if (!alive) return
        setUser(
          data?.member
            ? { ...data.member, username: data.member.username ?? null, allowedPages: data.member.allowedPages ?? null }
            : null,
        )
      } catch {
        if (alive) setUser(null)
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [router])

  return { user, loading }
}
