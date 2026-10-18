import { describe, expect, it } from 'vitest'
import { readAuthRuntimeConfig } from '@/lib/auth/runtime-config'

const env = {
  AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth.example.test', SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_test',
  AUTH_ORGANIZATION_ID: 'company', AUTH_APPLICATION_ID: 'affiliate', AUTH_APP_ORIGIN: 'https://affiliate.example.test', NODE_ENV: 'production',
}

describe('opt-in runtime auth configuration', () => {
  it('defaults to legacy, never auto-enables from stray credentials', () => {
    expect(readAuthRuntimeConfig({})).toEqual({ provider: 'legacy' })
    expect(readAuthRuntimeConfig({ SUPABASE_AUTH_URL: env.SUPABASE_AUTH_URL })).toEqual({ provider: 'legacy' })
  })
  it('requires explicit scope and trusted app origin', () => {
    const config = readAuthRuntimeConfig(env)
    expect(config).toMatchObject({ provider: 'supabase', issuer: 'https://auth.example.test/auth/v1', organizationId: 'company', applicationId: 'affiliate', appOrigin: env.AUTH_APP_ORIGIN })
    for (const name of ['AUTH_ORGANIZATION_ID', 'AUTH_APPLICATION_ID', 'AUTH_APP_ORIGIN']) {
      expect(() => readAuthRuntimeConfig({ ...env, [name]: '' })).toThrow()
    }
    for (const origin of ['http://affiliate.example.test', 'https://affiliate.example.test/path', 'https://user:pass@affiliate.example.test', 'https://affiliate.example.test?secret=x']) {
      expect(() => readAuthRuntimeConfig({ ...env, AUTH_APP_ORIGIN: origin })).toThrow()
    }
  })
  it('requires an admin key only for provisioning, never uses public key as admin', () => {
    expect(() => readAuthRuntimeConfig(env)).not.toThrow()
    expect(() => readAuthRuntimeConfig(env, { admin: true })).toThrow()
    expect(() => readAuthRuntimeConfig({ ...env, SUPABASE_AUTH_ADMIN_KEY: 'sb_publishable_test' }, { admin: true })).toThrow()
    expect(readAuthRuntimeConfig({ ...env, SUPABASE_AUTH_ADMIN_KEY: 'sb_secret_test' }, { admin: true })).toHaveProperty('adminKey', 'sb_secret_test')
  })
})
