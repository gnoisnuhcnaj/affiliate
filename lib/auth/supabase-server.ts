import 'server-only'
import { readAuthProviderPreparation, type AuthProviderPreparation } from '@/lib/auth/provider-config'
import type { PasswordVerification } from '@/lib/auth/provider'

const PASSWORD_TIMEOUT_MS = 10_000
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CREDENTIAL_ERRORS = new Set(['invalid_credentials', 'email_not_confirmed', 'phone_not_confirmed', 'user_banned'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Mock-tested password exchange only; deliberately not a session/cookie adapter. */
export function createSupabasePasswordVerifier(
  input: Extract<AuthProviderPreparation, { provider: 'supabase' }>,
  transport: typeof fetch,
) {
  const config = readAuthProviderPreparation({
    AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: input.url, SUPABASE_AUTH_PUBLIC_KEY: input.publicKey,
    // Reject insecure origins even when the caller runs outside production.
    NODE_ENV: 'production',
  })
  if (config.provider !== 'supabase') throw new Error('Konfigurasi Supabase Auth belum lengkap')

  return async (email: string, password: string): Promise<PasswordVerification> => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<PasswordVerification>((resolve) => {
      timer = setTimeout(() => {
        controller.abort()
        resolve({ status: 'unavailable' })
      }, PASSWORD_TIMEOUT_MS)
    })
    const exchange = async (): Promise<PasswordVerification> => {
      try {
        const response = await transport(`${config.url}/auth/v1/token?grant_type=password`, {
          method: 'POST', redirect: 'error', cache: 'no-store', signal: controller.signal,
          headers: { apikey: config.publicKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        })
        if (response.status === 400 || response.status === 422) {
          const error: unknown = await response.json()
          return isRecord(error) && typeof error.error_code === 'string' && CREDENTIAL_ERRORS.has(error.error_code)
            ? { status: 'invalid_credentials' } : { status: 'unavailable' }
        }
        if (!response.ok) return { status: 'unavailable' }
        const body: unknown = await response.json()
        if (!isRecord(body) || !isRecord(body.user) || typeof body.user.id !== 'string' || !UUID_PATTERN.test(body.user.id)) {
          return { status: 'unavailable' }
        }
        // Never return tokens or remote authorization metadata. Live integration must
        // implement refresh/logout/revocation before calling a password endpoint.
        return { status: 'verified', authUserId: body.user.id }
      } catch {
        return { status: 'unavailable' }
      }
    }
    try {
      return await Promise.race([exchange(), timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }
}
