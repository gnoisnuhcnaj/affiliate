'use client'

export type AccountProvider = 'legacy' | 'supabase' | 'unavailable'
export type AuthAccountState = 'none' | 'pending' | 'uncertain' | 'provisioned' | 'failed'

export interface AccountManagement {
  provider: AccountProvider
  canManage: boolean
  currentStaffId: string
  /** Auth is configured for private invitations; SMTP is not required. */
  invitationsEnabled?: boolean
  /** Separate readiness acknowledgement for verified-email recovery. */
  selfServiceEnabled?: boolean
}

export interface ManagedAccountAuth {
  state: AuthAccountState
  identityId?: string
  operationId?: string
  canReset?: boolean
  emailVerified?: boolean
}

export interface AccountListIdentity {
  id: string
  username?: string | null
  auth?: ManagedAccountAuth
}

export function isValidAccountEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

export { isValidAccountPassword } from '@/lib/auth/password-policy'
