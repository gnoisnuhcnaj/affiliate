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
  it('uses an explicitly allowed Docker origin without changing the canonical issuer', () => {
    const config = readAuthRuntimeConfig({ ...env,
      SUPABASE_AUTH_INTERNAL_URL: 'http://shared-svc-auth-123:8000/',
      SUPABASE_AUTH_INTERNAL_HOST: 'shared-svc-auth-123',
    })
    expect(config).toMatchObject({ url: env.SUPABASE_AUTH_URL, issuer: `${env.SUPABASE_AUTH_URL}/auth/v1`, internalUrl: 'http://shared-svc-auth-123:8000' })
    expect(readAuthRuntimeConfig(env)).not.toHaveProperty('internalUrl')
  })

  it('requires both internal settings and rejects malformed or non-Docker destinations', () => {
    for (const change of [
      { SUPABASE_AUTH_INTERNAL_URL: 'http://kong:8000' },
      { SUPABASE_AUTH_INTERNAL_HOST: 'kong' },
      { SUPABASE_AUTH_INTERNAL_URL: 'http://other:8000', SUPABASE_AUTH_INTERNAL_HOST: 'kong' },
    ]) expect(() => readAuthRuntimeConfig({ ...env, ...change })).toThrow()
    for (const [url, host] of [
      ['http://127.0.0.1:8000', '127.0.0.1'], ['http://[::1]:8000', '[::1]'],
      ['http://169.254.169.254:8000', '169.254.169.254'], ['http://2130706433:8000', '2130706433'],
      ['http://localhost:8000', 'localhost'], ['http://metadata:8000', 'metadata'],
      ['http://auth.example.com:8000', 'auth.example.com'], ['http://kong:9999', 'kong'],
      ['http://user:pass@kong:8000', 'kong'], ['http://kong:8000/auth/v1', 'kong'],
      ['http://kong:8000?key=x', 'kong'], ['http://kong:8000#fragment', 'kong'],
      ['ftp://kong:8000', 'kong'], ['http://kong.:8000', 'kong.'],
    ]) expect(() => readAuthRuntimeConfig({ ...env, SUPABASE_AUTH_INTERNAL_URL: url, SUPABASE_AUTH_INTERNAL_HOST: host })).toThrow()
    expect(() => readAuthRuntimeConfig({ ...env, SUPABASE_AUTH_URL: 'http://kong:8000',
      SUPABASE_AUTH_INTERNAL_URL: 'http://kong:8000', SUPABASE_AUTH_INTERNAL_HOST: 'kong' })).toThrow()
  })

  it('requires an admin key only for provisioning, never uses public key as admin', () => {
    expect(() => readAuthRuntimeConfig(env)).not.toThrow()
    expect(() => readAuthRuntimeConfig(env, { admin: true })).toThrow()
    expect(() => readAuthRuntimeConfig({ ...env, SUPABASE_AUTH_ADMIN_KEY: 'sb_publishable_test' }, { admin: true })).toThrow()
    expect(readAuthRuntimeConfig({ ...env, SUPABASE_AUTH_ADMIN_KEY: 'sb_secret_test' }, { admin: true })).toHaveProperty('adminKey', 'sb_secret_test')
  })
})
