import { describe, expect, it } from 'vitest'
import { readAuthIntegrationTarget } from '@/lib/auth/integration-target'

const env = { AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth-staging.example.test', SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_test',
  SUPABASE_AUTH_ADMIN_KEY: 'sb_secret_test', AUTH_ORGANIZATION_ID: 'test-company', AUTH_APPLICATION_ID: 'affiliate-test', AUTH_APP_ORIGIN: 'http://localhost:3010',
  AUTH_INTEGRATION_APPROVED: 'isolated-test-target', AUTH_INTEGRATION_ALLOWED_ORIGIN: 'https://auth-staging.example.test',
  AUTH_TEST_STAFF_EMAIL: 'staff@example.test', AUTH_TEST_CREATOR_EMAIL: 'creator@example.test', AUTH_TEST_EMAIL_OWNERSHIP_CONFIRMED: 'true', NODE_ENV: 'development' }

describe('real integration safety target', () => {
  it('accepts only explicitly approved exact staging origin with distinct emails', () => {
    expect(readAuthIntegrationTarget(env).config.applicationId).toBe('affiliate-test')
  })
  it('does not let internal transport bypass the approved live-fixture origin', () => {
    expect(() => readAuthIntegrationTarget({ ...env, SUPABASE_AUTH_INTERNAL_URL: 'http://shared-svc-production:8000',
      SUPABASE_AUTH_INTERNAL_HOST: 'shared-svc-production' })).toThrow()
  })
  it('rejects missing approval, prod target, aliases and repeated emails', () => {
    for (const change of [
      { AUTH_INTEGRATION_APPROVED: '' }, { SUPABASE_AUTH_URL: 'https://supabase.livougroup.com' },
      { SUPABASE_AUTH_URL: 'https://auth.example.com', AUTH_INTEGRATION_ALLOWED_ORIGIN: 'https://auth.example.com' },
      { AUTH_INTEGRATION_ALLOWED_ORIGIN: 'https://other-staging.example.test' }, { AUTH_TEST_CREATOR_EMAIL: env.AUTH_TEST_STAFF_EMAIL },
      { AUTH_TEST_EMAIL_OWNERSHIP_CONFIRMED: 'false' },
    ]) expect(() => readAuthIntegrationTarget({ ...env, ...change })).toThrow()
  })
})
