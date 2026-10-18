import 'server-only'
import { readAuthRuntimeConfig } from './runtime-config'

/** Deliberately requires a separate exact-origin operator acknowledgement.
 * A marker alone cannot prove infrastructure isolation; approval/backup records
 * and a dedicated database/keys are still required before running the harness.
 */
export function readAuthIntegrationTarget(env: Record<string, string | undefined>) {
  if (env.AUTH_INTEGRATION_APPROVED !== 'isolated-test-target') throw new Error('Isolated Auth target approval missing')
  const config = readAuthRuntimeConfig(env, { admin: true })
  if (config.provider !== 'supabase') throw new Error('Supabase Auth test configuration required')
  const host = new URL(config.url).hostname
  if (host === 'supabase.livougroup.com' || env.AUTH_INTEGRATION_ALLOWED_ORIGIN !== config.url ||
    !/(^|[.-])(test|staging|dev|localhost)([.-]|$)/i.test(host)) throw new Error('Refusing non-isolated Auth target')
  const staffEmail = env.AUTH_TEST_STAFF_EMAIL?.trim().toLowerCase()
  const creatorEmail = env.AUTH_TEST_CREATOR_EMAIL?.trim().toLowerCase()
  if (!staffEmail || !creatorEmail || staffEmail === creatorEmail ||
    !env.AUTH_TEST_EMAIL_OWNERSHIP_CONFIRMED || env.AUTH_TEST_EMAIL_OWNERSHIP_CONFIRMED !== 'true') {
    throw new Error('Two distinct approved real test emails are required')
  }
  return { config, staffEmail, creatorEmail }
}
