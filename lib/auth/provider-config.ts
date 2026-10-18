/** Preparation only: login routes do not select this provider until cutover is implemented. */
export type AuthProviderPreparation =
  | { provider: 'legacy' }
  | { provider: 'supabase'; url: string; publicKey: string }

export function readAuthProviderPreparation(env: Record<string, string | undefined>): AuthProviderPreparation {
  const provider = env.AUTH_PROVIDER?.trim() || 'legacy'
  if (provider === 'legacy') return { provider }
  if (provider !== 'supabase') throw new Error('AUTH_PROVIDER tidak dikenal')
  const value = env.SUPABASE_AUTH_URL?.trim()
  const publicKey = env.SUPABASE_AUTH_PUBLIC_KEY?.trim()
  if (!value || !publicKey) throw new Error('Konfigurasi Supabase Auth belum lengkap')
  let url: URL
  try { url = new URL(value) } catch { throw new Error('URL Supabase Auth tidak valid') }
  const local = env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('URL Supabase Auth harus origin HTTPS tanpa kredensial')
  // Legacy anon keys are JWTs; never accept a service-role JWT or a secret API key.
  if (publicKey.startsWith('sb_secret_')) throw new Error('Gunakan public key, bukan secret key')
  if (publicKey.includes('.')) {
    try {
      const payload: unknown = JSON.parse(atob(publicKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (!payload || typeof payload !== 'object' || !('role' in payload) || payload.role !== 'anon') throw new Error('Invalid public key')
    } catch { throw new Error('Public key Supabase Auth tidak valid atau bukan anon') }
  } else if (!publicKey.startsWith('sb_publishable_')) throw new Error('Public key Supabase Auth tidak dikenali')
  return { provider: 'supabase', url: url.origin, publicKey }
}
