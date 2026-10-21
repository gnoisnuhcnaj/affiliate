import 'server-only'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { sessionSecret } from '@/lib/session-config'
import { readAuthRuntimeConfig, type SupabaseRuntimeConfig } from './runtime-config'

/** Invitations require working Auth, not SMTP or email recovery readiness. */
export function requireInvitationConfig(): SupabaseRuntimeConfig {
  if (!credentialsSecretConfigured() || !sessionSecret()) throw new Error('Konfigurasi autentikasi belum siap')
  const config = readAuthRuntimeConfig(process.env, { admin: true })
  if (config.provider !== 'supabase') throw new Error('Supabase Auth belum dikonfigurasi')
  return config
}

export function isInvitationsEnabled(): boolean {
  try { requireInvitationConfig(); return true } catch { return false }
}

/** This separate opt-in gate controls verified-email recovery only. */
export function isSelfServiceEnabled(): boolean {
  return process.env.AUTH_SELF_SERVICE_ENABLED === 'true' && isInvitationsEnabled()
}

export function requireSelfServiceConfig(): SupabaseRuntimeConfig {
  if (process.env.AUTH_SELF_SERVICE_ENABLED !== 'true') throw new Error('Pemulihan email belum diaktifkan')
  return requireInvitationConfig()
}
