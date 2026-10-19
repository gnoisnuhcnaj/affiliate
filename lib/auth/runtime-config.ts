import 'server-only'
import { readAuthProviderPreparation } from './provider-config'

export type SupabaseRuntimeConfig = {
  provider: 'supabase'; url: string; issuer: string; publicKey: string
  organizationId: string; applicationId: string; appOrigin: string; adminKey?: string; internalUrl?: string
}

export function readAuthRuntimeConfig(
  env: Record<string, string | undefined>, options: { admin?: boolean } = {},
): { provider: 'legacy' } | SupabaseRuntimeConfig {
  const preparation = readAuthProviderPreparation(env)
  if (preparation.provider === 'legacy') return preparation
  const organizationId = env.AUTH_ORGANIZATION_ID?.trim()
  const applicationId = env.AUTH_APPLICATION_ID?.trim()
  const origin = env.AUTH_APP_ORIGIN?.trim()
  if (!organizationId || !applicationId || !origin) throw new Error('Konteks Supabase Auth belum lengkap')
  let url: URL
  try { url = new URL(origin) } catch { throw new Error('Origin aplikasi tidak valid') }
  const local = env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password ||
    url.pathname !== '/' || url.search || url.hash) throw new Error('Origin aplikasi tidak valid')
  const config: SupabaseRuntimeConfig = { ...preparation, issuer: `${preparation.url}/auth/v1`, organizationId, applicationId, appOrigin: url.origin }
  const internalValue = env.SUPABASE_AUTH_INTERNAL_URL?.trim()
  const internalHost = env.SUPABASE_AUTH_INTERNAL_HOST?.trim()
  if (internalValue || internalHost) {
    if (!internalValue || !internalHost) throw new Error('URL dan host internal Auth harus diisi bersama')
    let internal: URL
    try { internal = new URL(internalValue) } catch { throw new Error('Origin internal Auth tidak valid') }
    // Exact server-configured Docker DNS label, not arbitrary HTTP/IP/FQDN.
    // Private DNS routing is still enforced by the deployment network, not by
    // this string validation. Never derive this allowlist from request input.
    const dockerLabel = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/
    if (!dockerLabel.test(internalHost) || ['localhost', 'metadata'].includes(internalHost) ||
      !['http:', 'https:'].includes(internal.protocol) || internal.hostname !== internalHost || internal.port !== '8000' ||
      internal.username || internal.password || internal.pathname !== '/' || internal.search || internal.hash) {
      throw new Error('Origin internal Auth harus host Docker yang diizinkan pada port 8000')
    }
    config.internalUrl = internal.origin
  }
  if (options.admin) {
    const adminKey = env.SUPABASE_AUTH_ADMIN_KEY?.trim()
    if (!adminKey) throw new Error('Admin key Supabase Auth belum dikonfigurasi')
    if (!adminKey.startsWith('sb_secret_')) {
      try {
        const parts = adminKey.split('.')
        const payload: unknown = JSON.parse(Buffer.from(parts[1] ?? '', 'base64url').toString('utf8'))
        if (parts.length !== 3 || !payload || typeof payload !== 'object' || !('role' in payload) || payload.role !== 'service_role') throw new Error()
      } catch { throw new Error('Admin key Supabase Auth tidak valid') }
    }
    config.adminKey = adminKey
  }
  return config
}
