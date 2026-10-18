import { describe, expect, it } from 'vitest'
import { readAuthProviderPreparation } from '@/lib/auth/provider-config'

describe('Supabase Auth preparation configuration', () => {
  it('keeps legacy unchanged unless explicitly configured', () => {
    expect(readAuthProviderPreparation({})).toEqual({ provider: 'legacy' })
    expect(() => readAuthProviderPreparation({ AUTH_PROVIDER: 'other' })).toThrow()
    expect(() => readAuthProviderPreparation({ AUTH_PROVIDER: 'supabase' })).toThrow()
  })
  it('rejects credentials in URLs, insecure production endpoints and privileged keys', () => {
    const env = { AUTH_PROVIDER: 'supabase', SUPABASE_AUTH_URL: 'https://auth.example.com', SUPABASE_AUTH_PUBLIC_KEY: 'sb_publishable_synthetic', NODE_ENV: 'production' }
    expect(readAuthProviderPreparation(env)).toMatchObject({ provider: 'supabase', url: 'https://auth.example.com' })
    for (const url of ['http://auth.example.com', 'https://user:secret@auth.example.com', 'https://auth.example.com?key=secret', 'https://auth.example.com/auth/v1']) expect(() => readAuthProviderPreparation({ ...env, SUPABASE_AUTH_URL: url })).toThrow()
    expect(() => readAuthProviderPreparation({ ...env, SUPABASE_AUTH_PUBLIC_KEY: 'sb_secret_synthetic' })).toThrow()
    const jwt = `header.${btoa(JSON.stringify({ role: 'service_role' }))}.signature`
    expect(() => readAuthProviderPreparation({ ...env, SUPABASE_AUTH_PUBLIC_KEY: jwt })).toThrow()
    expect(readAuthProviderPreparation({ ...env, NODE_ENV: 'development', SUPABASE_AUTH_URL: 'http://127.0.0.1:54321' })).toMatchObject({ provider: 'supabase' })
  })
})
