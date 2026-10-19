import 'server-only'
import { getDbOrThrow } from '@/db'
import { credentialsSecretConfigured } from '@/lib/crypto'
import { sessionSecret } from '@/lib/session-config'
import { initialOwnerAvailable } from './bootstrap-owner'
import { readAuthRuntimeConfig } from './runtime-config'

/** Public page status is deliberately coarse: no IDs, emails, secrets or counts. */
export async function initialOwnerSetupStatus(): Promise<'available' | 'closed' | 'unavailable'> {
  if (!process.env.AUTH_OWNER_BOOTSTRAP_TOKEN?.trim() || !sessionSecret() || !credentialsSecretConfigured()) return 'unavailable'
  try {
    const config = readAuthRuntimeConfig(process.env, { admin: true })
    if (config.provider !== 'supabase') return 'unavailable'
    return await initialOwnerAvailable(await getDbOrThrow()) ? 'available' : 'closed'
  } catch { return 'unavailable' }
}
