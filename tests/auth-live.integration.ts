/** Manual, opt-in real-provider acceptance. Excluded from default *.test.ts glob.
 * Run only against a separately approved isolated Auth stack. This creates two
 * remote test identities; it intentionally does not delete them automatically.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { createHmac, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { readAuthIntegrationTarget } from '@/lib/auth/integration-target'
import { createAuthProvider } from '@/lib/auth/supabase-client'

const { config, staffEmail, creatorEmail } = readAuthIntegrationTarget(process.env)
const staffPassword = process.env.AUTH_TEST_STAFF_PASSWORD
const creatorPassword = process.env.AUTH_TEST_CREATOR_PASSWORD
if (!staffPassword || !creatorPassword || staffPassword.length < 12 || creatorPassword.length < 12) {
  throw new Error('Dedicated test passwords must be supplied securely; no defaults')
}
const provider = createAuthProvider(config)
const sessions: string[] = []
const subjects: string[] = []
let staffTokens: Awaited<ReturnType<typeof provider.password>> | undefined
let creatorTokens: Awaited<ReturnType<typeof provider.password>> | undefined

/** Standard TOTP, computed transiently; never print or persist the shared secret. */
function totp(secret: string, time: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of secret.toUpperCase().replace(/=+$/, '')) {
    const value = alphabet.indexOf(char)
    if (value < 0) throw new Error('Invalid TOTP encoding')
    bits += value.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30_000)))
  const hash = createHmac('sha1', Buffer.from(bytes)).update(counter).digest()
  const offset = hash[hash.length - 1] & 15
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0')
}

afterAll(async () => {
  for (const token of sessions) await provider.logout(token).catch(() => {})
  // IDs only, never keys/passwords/session tokens. Retain for approved teardown.
  console.info('Isolated test identity UUIDs retained for operator review:', subjects)
})

describe('REAL isolated Supabase password lifecycle — NOT production', () => {
  it('checks public signup configuration before provisioning any test identity', async () => {
    const response = await fetch(`${config.url}/auth/v1/settings`, {
      headers: { apikey: config.publicKey }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000),
    })
    expect(response.status).toBe(200)
    const settings: unknown = await response.json()
    expect(settings).toMatchObject({ disable_signup: true })
  })

  it('provisions distinct approved staff/creator identities then checks login, refresh and wrong password', async () => {
    for (const [email, password] of [[staffEmail, staffPassword], [creatorEmail, creatorPassword]]) {
      const operationId = randomUUID()
      const created = await provider.provision({ email, password: password!, operationId, emailOwnershipConfirmed: true })
      subjects.push(created.subject)
      const proof = await provider.inspectProvisionedUser(created.subject)
      expect(proof.operationId).toBe(operationId)
      const login = await provider.password(email, password!)
      sessions.push(login.accessToken)
      expect(login.subject).toBe(created.subject)
      await expect(provider.password(email, `${password!}-wrong`)).rejects.toMatchObject({ kind: 'invalid_credentials' })
      const refreshed = await provider.refresh(login.refreshToken)
      sessions.push(refreshed.accessToken)
      expect(refreshed.subject).toBe(created.subject)
      expect((await provider.user(refreshed.accessToken)).subject).toBe(created.subject)
      if (email === staffEmail) staffTokens = refreshed
      else creatorTokens = refreshed
    }
    expect(subjects[0]).not.toBe(subjects[1])
  })

  it('enrolls/verifies staff TOTP and preserves AAL2 during refresh', async () => {
    if (!staffTokens) throw new Error('Staff login prerequisite did not complete')
    const challenge = await provider.mfaStart(staffTokens)
    if (!challenge.enrollment?.secret) throw new Error('Fresh isolated identity expected; do not reuse existing identities')
    const verified = await provider.mfaVerify(staffTokens, challenge.factorId, challenge.challengeId, totp(challenge.enrollment.secret, Date.now()))
    expect(verified.assuranceLevel).toBe('aal2')
    sessions.push(verified.accessToken)
    const refreshed = await provider.refresh(verified.refreshToken)
    expect(refreshed.assuranceLevel).toBe('aal2')
    sessions.push(refreshed.accessToken)
    staffTokens = refreshed
  })

  it('logs out creator session and rejects reuse of its rotating refresh token', async () => {
    if (!creatorTokens) throw new Error('Creator login prerequisite did not complete')
    await provider.logout(creatorTokens.accessToken)
    await expect(provider.refresh(creatorTokens.refreshToken)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('resets the known creator UUID and rejects the previous password', async () => {
    const replacement = process.env.AUTH_TEST_CREATOR_RESET_PASSWORD
    if (!replacement || replacement.length < 12 || replacement === creatorPassword) throw new Error('Separate approved test reset password required')
    await provider.resetPassword(subjects[1], replacement)
    await expect(provider.password(creatorEmail, creatorPassword!)).rejects.toMatchObject({ kind: 'invalid_credentials' })
    const changed = await provider.password(creatorEmail, replacement)
    expect(changed.subject).toBe(subjects[1])
    sessions.push(changed.accessToken)
  })

  it('proves the public signup endpoint rejects the already-approved test email', async () => {
    // Reuse an approved existing fixture address: a misconfiguration must not
    // accidentally create an unapproved third account or send to an unknown inbox.
    const client = createClient(config.url, config.publicKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    const result = await client.auth.signUp({ email: staffEmail, password: staffPassword! })
    expect(result.error?.code).toBe('signup_disabled')
  })
})
