import 'server-only'
import { createClient } from '@supabase/supabase-js'
import type { SupabaseRuntimeConfig } from './runtime-config'
import type { SessionTokens } from './session-store'

const TIMEOUT_MS = 10_000

function memoryStorage(accessToken: string, config: SupabaseRuntimeConfig) {
  let claims: unknown
  try { claims = JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8')) }
  catch { throw new AuthProviderError('invalid_credentials') }
  if (!claims || typeof claims !== 'object' || !('sub' in claims) || typeof claims.sub !== 'string' ||
    !('iss' in claims) || claims.iss !== config.issuer || !('aud' in claims) || claims.aud !== 'authenticated' ||
    !('exp' in claims) || typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now() + 120_000) {
    throw new AuthProviderError('invalid_credentials')
  }
  // User-scoped password replacement must never trigger a refresh exchange.
  const disabledRefreshToken = 'unused-no-refresh'
  const session = JSON.stringify({ access_token: accessToken, refresh_token: disabledRefreshToken, expires_at: claims.exp,
    user: { id: claims.sub } })
  return {
    async getItem() { return session },
    async setItem() {},
    async removeItem() {},
  }
}

export class AuthProviderError extends Error {
  constructor(readonly kind: 'invalid_credentials' | 'unavailable' | 'conflict') {
    super(kind === 'invalid_credentials' ? 'Username atau password salah' : 'Layanan autentikasi tidak tersedia')
  }
}

/** New client per operation; no shared user session, browser storage or refresh loop. */
export function createAuthProvider(config: SupabaseRuntimeConfig, transport: typeof fetch = fetch) {
  const transportUrl = config.internalUrl ?? config.url
  const transportOrigin = new URL(transportUrl).origin
  const boundedFetch: typeof fetch = async (input, init) => {
    // auth-js retries refresh transport/5xx failures internally. An ambiguous
    // rotating-token exchange must instead end this session and require login.
    const unavailable = () => Response.json({ error_code: 'provider_unavailable', msg: 'Auth unavailable' }, { status: 400 })
    const controller = new AbortController()
    const signal = init?.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const cancelBody = () => { void reader?.cancel().catch(() => {}) }
    let onAbort: () => void = () => {}
    const aborted = new Promise<Response>(resolve => {
      onAbort = () => { cancelBody(); resolve(unavailable()) }
      signal.addEventListener('abort', onAbort, { once: true })
      if (signal.aborted) onAbort()
    })
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    const exchange = async (): Promise<Response> => {
      try {
        if (signal.aborted) return unavailable()
        const destination = new URL(input instanceof Request ? input.url : String(input))
        if (destination.origin !== transportOrigin || destination.username || destination.password ||
          !destination.pathname.startsWith('/auth/v1/')) return unavailable()
        const response = await transport(input, { ...init, redirect: 'error', cache: 'no-store', signal })
        if (signal.aborted) { void response.body?.cancel().catch(() => {}); return unavailable() }
        if (response.status >= 500 || response.status === 429 || response.status >= 300 && response.status < 400) {
          void response.body?.cancel().catch(() => {})
          return unavailable()
        }
        // Bound streamed bytes before allocation; Content-Length is not trusted.
        reader = response.body?.getReader()
        const chunks: Uint8Array[] = []
        let length = 0
        if (reader) {
          try {
            while (true) {
              const { value, done } = await reader.read()
              if (done) break
              length += value.byteLength
              if (length > 1024 * 1024 || signal.aborted) { cancelBody(); return unavailable() }
              chunks.push(value)
            }
          } finally { reader.releaseLock() }
        }
        if (signal.aborted) return unavailable()
        const bytes = new Uint8Array(length)
        let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
        return new Response([204, 205, 304].includes(response.status) ? null : bytes, { status: response.status, statusText: response.statusText, headers: response.headers })
      } catch { return unavailable() }
    }
    try {
      return await Promise.race([exchange(), aborted])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
  }
  const client = (admin = false, authorization?: string, storage?: {
    getItem(key: string): Promise<string | null>
    setItem(key: string, value: string): Promise<void>
    removeItem(key: string): Promise<void>
  }) => {
    const key = admin ? config.adminKey : config.publicKey
    if (!key) throw new AuthProviderError('unavailable')
    return createClient(transportUrl, key, {
      auth: { autoRefreshToken: false, persistSession: Boolean(storage), detectSessionInUrl: false, ...(storage ? { storage } : {}) },
      global: { fetch: boundedFetch, ...(authorization ? { headers: { Authorization: `Bearer ${authorization}` } } : {}) },
    })
  }
  const credentials = (session: { access_token: string; refresh_token: string; expires_at?: number; user: { id: string; email?: string | null; email_confirmed_at?: string | null } } | null): SessionTokens & { subject: string; assuranceLevel: 'aal1' | 'aal2'; email: string | null; emailConfirmedAt: string | null } => {
    if (!session?.user.id || !session.access_token || !session.refresh_token || !session.expires_at || session.expires_at * 1000 <= Date.now()) throw new AuthProviderError('unavailable')
    // This is binding validation of tokens returned by the trusted Auth server,
    // not standalone JWT authentication. Runtime also calls getUser server-side.
    let claims: unknown
    try { claims = JSON.parse(Buffer.from(session.access_token.split('.')[1] ?? '', 'base64url').toString('utf8')) }
    catch { throw new AuthProviderError('unavailable') }
    if (!claims || typeof claims !== 'object' || !('iss' in claims) || claims.iss !== config.issuer ||
      !('sub' in claims) || claims.sub !== session.user.id || !('aud' in claims) || claims.aud !== 'authenticated' ||
      !('exp' in claims) || typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now() ||
      !('aal' in claims) || (claims.aal !== 'aal1' && claims.aal !== 'aal2')) throw new AuthProviderError('unavailable')
    return { subject: session.user.id, accessToken: session.access_token, refreshToken: session.refresh_token,
      accessExpiresAt: new Date(Math.min(session.expires_at, claims.exp) * 1000).toISOString(), assuranceLevel: claims.aal,
      email: session.user.email?.trim().toLowerCase() || null, emailConfirmedAt: session.user.email_confirmed_at ?? null }
  }
  return {
    async password(email: string, password: string) {
      try {
        const { data, error } = await client().auth.signInWithPassword({ email, password })
        if (error) throw new AuthProviderError(['invalid_credentials', 'email_not_confirmed', 'user_banned'].includes(error.code ?? '') ? 'invalid_credentials' : 'unavailable')
        return credentials(data.session)
      } catch (error) {
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
    async refresh(refreshToken: string) {
      try {
        const { data, error } = await client().auth.refreshSession({ refresh_token: refreshToken })
        if (error) throw new AuthProviderError('unavailable')
        return credentials(data.session)
      } catch { throw new AuthProviderError('unavailable') }
    },
    async user(accessToken: string) {
      try {
        const { data, error } = await client().auth.getUser(accessToken)
        if (error) {
          const rejected = error.code !== 'provider_unavailable' && (
            error.status === 401 || error.status === 403 ||
            ['bad_jwt', 'session_not_found', 'user_not_found', 'user_banned', 'invalid_credentials', 'no_authorization'].includes(error.code ?? '')
          )
          throw new AuthProviderError(rejected ? 'invalid_credentials' : 'unavailable')
        }
        if (!data.user) throw new AuthProviderError('unavailable')
        return { subject: data.user.id }
      } catch (error) {
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
    async logout(accessToken: string) {
      try {
        const { error } = await client().auth.admin.signOut(accessToken, 'local')
        if (error) throw new AuthProviderError('unavailable')
      } catch { throw new AuthProviderError('unavailable') }
    },
    async mfaStart(tokens: SessionTokens) {
      const auth = client().auth
      const attached = await auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken })
      if (attached.error) throw new AuthProviderError('unavailable')
      const factors = await auth.mfa.listFactors()
      if (factors.error) throw new AuthProviderError('unavailable')
      const verified = factors.data.totp.find(factor => factor.status === 'verified')
      let factorId = verified?.id
      let enrollment: { qrCode: string; secret: string } | undefined
      if (!factorId) {
        // A cancelled/expired first enrollment must not exhaust factor slots or
        // block retry on the same friendlyName. Never remove verified factors.
        for (const factor of factors.data.all.filter(item => item.factor_type === 'totp' && item.status === 'unverified')) {
          const removed = await auth.mfa.unenroll({ factorId: factor.id })
          if (removed.error) throw new AuthProviderError('unavailable')
        }
        const result = await auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Company staff authenticator' })
        if (result.error) throw new AuthProviderError('unavailable')
        factorId = result.data.id
        enrollment = { qrCode: result.data.totp.qr_code, secret: result.data.totp.secret }
      }
      const challenge = await auth.mfa.challenge({ factorId })
      if (challenge.error) throw new AuthProviderError('unavailable')
      return { factorId, challengeId: challenge.data.id, enrollment }
    },
    async mfaVerify(tokens: SessionTokens, factorId: string, challengeId: string, code: string) {
      const auth = client().auth
      const attached = await auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken })
      if (attached.error) throw new AuthProviderError('unavailable')
      const result = await auth.mfa.verify({ factorId, challengeId, code })
      if (result.error) throw new AuthProviderError('invalid_credentials')
      const assurance = await auth.mfa.getAuthenticatorAssuranceLevel()
      if (assurance.error || assurance.data.currentLevel !== 'aal2') throw new AuthProviderError('invalid_credentials')
      return { ...credentials({ ...result.data, expires_at: Math.floor(Date.now() / 1000) + result.data.expires_in }), assuranceLevel: 'aal2' as const }
    },
    async inspectProvisionedUser(subject: string) {
      const { data, error } = await client(true).auth.admin.getUserById(subject)
      if (error || !data.user) throw new AuthProviderError('unavailable')
      return { subject: data.user.id, email: data.user.email, emailConfirmedAt: data.user.email_confirmed_at ?? null,
        operationId: data.user.app_metadata.provisioning_operation as unknown,
        provisioningSource: data.user.app_metadata.provisioning_source as unknown,
        emailOwnershipVerified: data.user.app_metadata.email_ownership_verified as unknown }
    },
    /** Technical confirmation permits password login; it is NOT proof of inbox ownership. */
    async provisionInvited(input: { email: string; password: string; operationId: string }) {
      try {
        const { data, error } = await client(true).auth.admin.createUser({ email: input.email, password: input.password,
          email_confirm: true, app_metadata: { provisioning_operation: input.operationId, provisioning_source: 'invitation', email_ownership_verified: false } })
        if (error) throw new AuthProviderError(['email_exists', 'user_already_exists'].includes(error.code ?? '') ? 'conflict' : 'unavailable')
        if (!data.user) throw new AuthProviderError('unavailable')
        return { subject: data.user.id }
      } catch (error) {
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
    async provisionUnconfirmed(input: { email: string; password: string; operationId: string }) {
      try {
        const { data, error } = await client(true).auth.admin.createUser({ email: input.email, password: input.password,
          email_confirm: false, app_metadata: { provisioning_operation: input.operationId } })
        if (error) throw new AuthProviderError(['email_exists', 'user_already_exists'].includes(error.code ?? '') ? 'conflict' : 'unavailable')
        if (!data.user) throw new AuthProviderError('unavailable')
        return { subject: data.user.id }
      } catch (error) {
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
    async resendSignup(email: string): Promise<void> {
      try {
        const { error } = await client().auth.resend({ type: 'signup', email })
        if (error) throw new AuthProviderError('unavailable')
      } catch { throw new AuthProviderError('unavailable') }
    },
    async verifyEmailCode(email: string, code: string, type: 'signup' | 'recovery') {
      let accessToken: string | undefined
      try {
        const { data, error } = await client().auth.verifyOtp({ email, token: code, type })
        if (error) throw new AuthProviderError(['invalid_credentials', 'otp_expired', 'otp_disabled', 'otp_not_found'].includes(error.code ?? '') ? 'invalid_credentials' : 'unavailable')
        accessToken = data.session?.access_token
        const tokens = credentials(data.session)
        return { subject: tokens.subject, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
          accessExpiresAt: tokens.accessExpiresAt, assuranceLevel: tokens.assuranceLevel }
      } catch (error) {
        if (accessToken) await client().auth.admin.signOut(accessToken, 'local').catch(() => {})
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
    async sendRecovery(email: string): Promise<void> {
      try {
        const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: `${config.appOrigin}/recover` })
        if (error) throw new AuthProviderError('unavailable')
      } catch { throw new AuthProviderError('unavailable') }
    },
    async changeOwnPassword(accessToken: string, password: string) {
      let subjectId: string | undefined
      try {
        const auth = client(false, accessToken, memoryStorage(accessToken, config))
        const { data: current, error: lookupError } = await auth.auth.getUser(accessToken)
        if (lookupError || !current.user?.id) throw new AuthProviderError('invalid_credentials')
        subjectId = current.user.id
        const { data, error } = await auth.auth.updateUser({ password })
        if (error || data.user?.id !== subjectId) throw new AuthProviderError('unavailable')
        return { subject: data.user.id }
      } catch (error) {
        if (subjectId) await client().auth.admin.signOut(accessToken, 'local').catch(() => {})
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
    async resetPassword(subject: string, password: string) {
      const { error } = await client(true).auth.admin.updateUserById(subject, { password })
      if (error) throw new AuthProviderError('unavailable')
    },
    async provision(input: { email: string; password: string; operationId: string; emailOwnershipConfirmed: boolean }) {
      if (input.emailOwnershipConfirmed !== true) throw new AuthProviderError('unavailable')
      try {
        const { data, error } = await client(true).auth.admin.createUser({ email: input.email, password: input.password,
          email_confirm: true, app_metadata: { provisioning_operation: input.operationId } })
        if (error) throw new AuthProviderError(['email_exists', 'user_already_exists'].includes(error.code ?? '') ? 'conflict' : 'unavailable')
        if (!data.user) throw new AuthProviderError('unavailable')
        return { subject: data.user.id }
      } catch (error) {
        if (error instanceof AuthProviderError) throw error
        throw new AuthProviderError('unavailable')
      }
    },
  }
}
