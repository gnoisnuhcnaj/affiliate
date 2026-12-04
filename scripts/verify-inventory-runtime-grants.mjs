// Disposable local PostgreSQL only: ignores application env and accepts no target URL.
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import pg from 'pg'
import { createInventoryCredential } from './inventory-scram.mjs'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
const exec = promisify(execFile)
const bin = '/opt/homebrew/opt/postgresql@17/bin'
const root = await mkdtemp(path.join(tmpdir(), 'inventory-grants-'))
const pools = []
let started = false
try {
  await exec(path.join(bin, 'initdb'), ['-D', path.join(root, 'db'), '-U', 'fixture_owner', '--auth-local=trust', '--auth-host=reject', '--encoding=UTF8', '--locale=C'])
  await writeFile(path.join(root, 'postgres.conf'), `listen_addresses=''\nunix_socket_directories='${root}'\nunix_socket_permissions=0700\nshared_buffers='32MB'\nmax_connections=8\n`)
  await exec(path.join(bin, 'pg_ctl'), ['-D', path.join(root, 'db'), '-l', path.join(root, 'log'), '-o', `-c config_file=${path.join(root, 'postgres.conf')}`, '-w', 'start'])
  started = true
  const pool = user => { const p = new pg.Pool({ host: root, database: 'postgres', user, max: 1, connectionTimeoutMillis: 4000 }); pools.push(p); return p }
  const owner = pool('fixture_owner')
  await migrate(drizzle(owner), { migrationsFolder: path.resolve('drizzle') })
  for (const file of ['internal-inventory-web-grants.sql', 'internal-inventory-machine-grants.sql']) await owner.query(await readFile(path.resolve('scripts', file), 'utf8'))
  await owner.query('CREATE ROLE fixture_web LOGIN; CREATE ROLE fixture_machine LOGIN; GRANT affiliate_inventory_web TO fixture_web; GRANT affiliate_internal_inventory_machine TO fixture_machine;')
  const { password, verifier } = createInventoryCredential()
  // Compare with PostgreSQL's implementation; neither password nor verifier is printed.
  await owner.query(`SET password_encryption='scram-sha-256'; ALTER ROLE fixture_web PASSWORD '${verifier}';`)
  assert.equal((await owner.query("SELECT rolpassword FROM pg_authid WHERE rolname='fixture_web'")).rows[0].rolpassword, verifier)
  const hmac = await import('node:crypto')
  const stored = verifier.split('$')[2].split(':')[0]
  const salted = hmac.pbkdf2Sync(password, Buffer.from(verifier.split('$')[1].split(':')[1], 'base64'), 4096, 32, 'sha256')
  assert.equal(hmac.createHash('sha256').update(hmac.createHmac('sha256',salted).update('Client Key').digest()).digest('base64'), stored)
  await writeFile(path.join(root, 'db', 'pg_hba.conf'), 'local all fixture_web scram-sha-256\nlocal all all trust\n')
  await owner.query('SELECT pg_reload_conf()')
  const authenticated = new pg.Pool({ host: root, database: 'postgres', user: 'fixture_web', password, max: 1, connectionTimeoutMillis: 4000 })
  pools.push(authenticated)
  assert.equal((await authenticated.query('SELECT current_user AS name')).rows[0].name, 'fixture_web')
  // Reuse the authenticated web connection after the HBA change.
  const web = authenticated, machine = pool('fixture_machine')
  let checks = 0
  const check = value => { assert.ok(value); checks++ }
  for (const p of [web, machine]) {
    check((await p.query('SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AS safe FROM pg_roles WHERE rolname=current_user')).rows[0].safe)
    check((await p.query("SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','iam') AND c.relkind IN ('r','p') AND pg_has_role(current_user,c.relowner,'USAGE')")).rowCount === 0)
    for (const q of ['SELECT tokens_encrypted FROM iam.sessions', 'SELECT * FROM accounts', 'SELECT * FROM products', 'SELECT * FROM contents', 'SELECT * FROM native_mobile_jobs']) {
      await assert.rejects(p.query(q), e => e.code === '42501'); checks++
    }
  }
  check((await web.query("SELECT has_table_privilege(current_user,'workspace_bridges','INSERT') AND has_column_privilege(current_user,'workspace_devices','fence','UPDATE') AND has_table_privilege(current_user,'workspace_settings','INSERT') AS ok")).rows[0].ok)
  for (const q of ['SELECT * FROM agent_access_tokens', 'SELECT public.workspace_bridge_verify(NULL,NULL)', 'UPDATE workspace_devices SET name=name']) { await assert.rejects(web.query(q), e => e.code === '42501'); checks++ }
  for (const q of ['SELECT credential_hash FROM workspace_bridges', 'SELECT * FROM agent_access_tokens', 'SELECT * FROM workspace_device_jobs', 'UPDATE workspace_devices SET fence=fence']) { await assert.rejects(machine.query(q), e => e.code === '42501'); checks++ }
  check((await web.query('SELECT * FROM workspace_bridges')).rowCount === 0)
  check((await machine.query('SELECT * FROM public.workspace_bridge_verify($1,$2)', ['a'.repeat(21), '0'.repeat(64)])).rowCount === 0)
  console.log(`PASS: ${checks} restricted runtime checks; disposable socket-only PostgreSQL; no production access.`)
} finally {
  await Promise.all(pools.map(p => p.end()))
  if (started) await exec(path.join(bin, 'pg_ctl'), ['-D', path.join(root, 'db'), '-m', 'fast', '-w', 'stop'])
  await rm(root, { recursive: true, force: true })
}
