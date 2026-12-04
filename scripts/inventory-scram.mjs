import { pbkdf2Sync, randomBytes, createHmac, createHash } from 'node:crypto'

/** Operator helper: no printing or persistence. Verifiers are credential-derived secrets too.
 * Passwords are generated ASCII; do not use this for arbitrary Unicode user passwords.
 */
export function createInventoryCredential() {
  const password = randomBytes(48).toString('base64url')
  const salt = randomBytes(16)
  const iterations = 4096
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256')
  const clientKey = createHmac('sha256', salted).update('Client Key').digest()
  const storedKey = createHash('sha256').update(clientKey).digest('base64')
  const serverKey = createHmac('sha256', salted).update('Server Key').digest('base64')
  salted.fill(0); clientKey.fill(0)
  return { password, verifier: `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey}:${serverKey}` }
}
