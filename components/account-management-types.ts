'use client'

export type AccountProvider = 'legacy' | 'supabase' | 'unavailable'
export type AuthAccountState = 'none' | 'pending' | 'uncertain' | 'provisioned' | 'failed'

export interface AccountManagement {
  provider: AccountProvider
  canManage: boolean
  currentStaffId: string
}

export interface ManagedAccountAuth {
  state: AuthAccountState
  identityId?: string
  operationId?: string
  canReset?: boolean
}

export interface AccountListIdentity {
  id: string
  username?: string | null
  auth?: ManagedAccountAuth
}

export function isValidAccountEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

export function isValidAccountPassword(password: string): boolean {
  return password.length >= 12 && password.length <= 256
}
