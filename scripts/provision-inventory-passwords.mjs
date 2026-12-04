// Operator-only. Reads an RSA public key on stdin and emits RSA-OAEP encrypted
// credentials. Neither plaintext passwords nor SCRAM verifiers go to stdout/argv.
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { publicEncrypt, constants } from 'node:crypto'
import { createInventoryCredential } from './inventory-scram.mjs'

const roles = ['affiliate_inventory_web_runtime', 'affiliate_inventory_machine_runtime']
export function prepareInventoryPasswords(publicKey) {
  const credentials = roles.map(role => ({ role, ...createInventoryCredential() }))
  // Encrypt first: an invalid recipient key must not consume the passwordless state.
  const encrypted = credentials.map(({ role, password }) => ({ role, encrypted: publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(password)).toString('base64') }))
  const sql = `BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='10s';
DO $$ BEGIN
IF (SELECT count(*) FROM pg_authid WHERE rolname IN ('${roles.join("','")}') AND rolpassword IS NULL AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb) <> 2 THEN RAISE EXCEPTION 'Runtime precondition failed'; END IF;
END $$;
${credentials.map(({ role, verifier }) => `ALTER ROLE ${role} PASSWORD '${verifier}';`).join('\n')}
COMMIT;`
  return { encrypted, sql }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    if (process.argv.slice(2).join(' ') !== '--apply-passwordless-inventory-roles') throw new Error('Explicit apply mode required')
    const publicKey = readFileSync(0, 'utf8')
    if (publicKey.length > 8192) throw new Error('Invalid key size')
    const { encrypted, sql } = prepareInventoryPasswords(publicKey)
    const run = spawnSync('docker', ['exec', '-i', '-u', 'postgres', 'openship-supabase-db', 'psql', '-X', '-q', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', timeout: 20_000, maxBuffer: 32_768 })
    if (run.error || run.status !== 0) throw new Error('Database command did not confirm success; inspect role metadata before retrying')
    process.stdout.write(JSON.stringify({ encrypted }) + '\n')
  } catch {
    // Do not echo psql stderr: DDL error detail can contain a credential verifier.
    process.stderr.write('Provisioning not confirmed. Do not retry automatically; check password-set booleans.\n')
    process.exitCode = 1
  }
}
