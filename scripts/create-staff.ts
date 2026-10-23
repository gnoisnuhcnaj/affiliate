/**
 * Bootstrap staff credentials directly against the database — needed because
 * the first admin must exist before anyone can log in (ADR-0010).
 *
 * Usage:
 *   pnpm staff:create -- --name "Andre" --username andre --password secret123 --role admin
 *   pnpm staff:create -- --member <id> --password newsecret [--role editor]  # reset credentials
 *   pnpm staff:create -- --env prod --name "Andre" --username andre --password secret123 --role admin
 *
 * Local (no DATABASE_URL): opens the PGlite data dir — run while the dev
 * server is STOPPED (single-process rule for data/pg).
 * Prod (--env prod): connects to DATABASE_URL from .env.production.
 */
import fs from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { Pool } from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migrateNodePg } from 'drizzle-orm/node-postgres/migrator'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import { nanoid } from 'nanoid'
import { STAFF_ROLES, type StaffRole } from '../db/schema'
import * as schema from '../db/schema'
import { hashPassword, isValidPassword, normalizeUsername } from '../lib/staff-auth'

function parseEnvFile(filePath: string): Record<string, string> {
  const vars: Record<string, string> = {}
  if (!fs.existsSync(filePath)) return vars
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_0-9]+)=(.*)$/)
    if (match) vars[match[1]] = match[2].trim()
  }
  return vars
}

const args = process.argv.slice(2)

function flagValue(name: string): string | undefined {
  const idx = args.indexOf(name)
  return idx >= 0 ? args[idx + 1] : undefined
}

const envName = flagValue('--env')
if (envName !== undefined && envName !== 'local' && envName !== 'prod') {
  console.error('--env harus "local" atau "prod"')
  process.exit(1)
}
const target: 'local' | 'prod' = envName === 'prod' ? 'prod' : 'local'

const envVars =
  target === 'prod' ? parseEnvFile(path.join(process.cwd(), '.env.production')) : parseEnvFile(path.join(process.cwd(), '.env'))

const name = flagValue('--name')
const usernameFlag = flagValue('--username')
const password = flagValue('--password')
const role = flagValue('--role')
const memberId = flagValue('--member')

if (!password) {
  console.error('Password wajib: --password <plain>')
  process.exit(1)
}
if (!isValidPassword(password)) {
  console.error('Password harus 6–256 karakter')
  process.exit(1)
}
if (role !== undefined && !(STAFF_ROLES as readonly string[]).includes(role)) {
  console.error(`Role harus salah satu dari: ${STAFF_ROLES.join(', ')}`)
  process.exit(1)
}

function resolveEnv(key: string): string | undefined {
  return envVars[key] ?? process.env[key]
}

const configuredProvider = resolveEnv('AUTH_PROVIDER')?.trim() || 'legacy'
if (configuredProvider !== 'legacy') {
  console.error('staff:create hanya tersedia saat AUTH_PROVIDER=legacy; kelola akun melalui dashboard Auth.')
  process.exit(1)
}

async function main(): Promise<void> {
  const migrationsFolder = path.join(process.cwd(), 'drizzle')

  if (target === 'prod') {
    const databaseUrl = resolveEnv('DATABASE_URL')
    if (!databaseUrl) {
      console.error('DATABASE_URL tidak ditemukan di .env.production — tidak bisa mengakses DB produksi')
      process.exit(1)
    }
    const pool = new Pool({ connectionString: databaseUrl })
    try {
      const db = drizzleNodePg(pool, { schema })
      await migrateNodePg(db, { migrationsFolder })
      await run(db)
    } finally {
      await pool.end()
    }
    return
  }

  // Local: embedded PGlite under data/pg (dev server must be stopped).
  const dataDir = path.join(process.cwd(), 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  const client = new PGlite(path.join(dataDir, 'pg'))
  try {
    const db = drizzlePglite(client, { schema })
    await migratePglite(db, { migrationsFolder })
    await run(db)
  } finally {
    await client.close()
  }
}

type StaffDb = ReturnType<typeof drizzleNodePg<typeof schema>> | ReturnType<typeof drizzlePglite<typeof schema>>

async function run(db: StaffDb): Promise<void> {
  // These were validated at startup; the narrowing is lost inside run().
  const staffPassword = password as string
  const username = usernameFlag !== undefined ? normalizeUsername(usernameFlag) : undefined
  if (username !== undefined && !/^[a-z0-9._-]{3,20}$/.test(username)) {
    console.error('Username 3-20 karakter: huruf kecil, angka, titik, garis bawah, atau strip')
    process.exit(1)
  }

  if (memberId) {
    // Attach/reset credentials on an existing member.
    const existing = (await db.select().from(schema.teamMembers).where(eq(schema.teamMembers.id, memberId)).limit(1))[0]
    if (!existing) {
      console.error(`Member ${memberId} tidak ditemukan`)
      process.exit(1)
    }
    if (existing.type === 'agent' && username !== undefined) {
      console.error('Agent tidak boleh punya login')
      process.exit(1)
    }
    const enrolled = (await db.select({ id: schema.iamPrincipalMappings.id }).from(schema.iamPrincipalMappings).where(eq(schema.iamPrincipalMappings.staffId, memberId)).limit(1))[0]
    if (enrolled) throw new Error('Member sudah dimigrasikan ke Auth pusat. Gunakan workflow reset Auth; CLI legacy tidak diizinkan.')
    await db
      .update(schema.teamMembers)
      .set({
        ...(username !== undefined ? { username } : {}),
        passwordHash: hashPassword(staffPassword),
        ...(role !== undefined ? { role: role as StaffRole } : {}),
      })
      .where(eq(schema.teamMembers.id, memberId))
    console.log(`Kredensial di-update untuk member "${existing.name}" (${memberId})`)
    return
  }

  // Create a new member with credentials.
  if (!name?.trim()) {
    console.error('Nama wajib: --name "Nama Staff" (atau pakai --member <id> untuk update member existing)')
    process.exit(1)
  }
  if (!username) {
    console.error('Username wajib: --username <handle>')
    process.exit(1)
  }
  const taken = (
    await db.select({ id: schema.teamMembers.id }).from(schema.teamMembers).where(eq(schema.teamMembers.username, username)).limit(1)
  )[0]
  if (taken) {
    console.error(`Username "${username}" sudah dipakai`)
    process.exit(1)
  }
  const id = nanoid()
  await db.insert(schema.teamMembers).values({
    id,
    name: name.trim(),
    type: 'human',
    status: 'active',
    notes: null,
    username,
    passwordHash: hashPassword(staffPassword),
    role: (role as StaffRole | undefined) ?? 'admin',
    createdAt: new Date().toISOString(),
  })
  console.log(`Staff dibuat: "${name.trim()}" (username: ${username}, role: ${(role as StaffRole | undefined) ?? 'admin'})`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Gagal:', err)
    process.exit(1)
  })
