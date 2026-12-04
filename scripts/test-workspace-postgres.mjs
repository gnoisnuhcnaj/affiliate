#!/usr/bin/env node
/** Creates a private, Unix-socket-only disposable PostgreSQL cluster. Never reads application env. */
import { mkdtemp, writeFile, rm, access, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)
let directory, started = false
let stopping = false
const bin = process.env.WORKSPACE_TEST_PG_BIN || '/opt/homebrew/opt/postgresql@17/bin'
async function stop() {
  if (stopping) return
  stopping = true
  let stopped = !started
  if (started && directory) {
    try { await exec(path.join(bin, 'pg_ctl'), ['-D', path.join(directory, 'data'), '-m', 'fast', '-w', 'stop'], { timeout: 30_000 }); stopped = true }
    catch { console.error(`Temporary cluster could not stop; preserved at ${directory}`) }
  }
  if (directory && stopped) await rm(directory, { recursive: true, force: true })
}
async function main() {
  await access(path.join(bin, 'initdb'))
  directory = await mkdtemp(path.join(tmpdir(), 'affiliate-pgtest-'))
  await chmod(directory, 0o700)
  const data = path.join(directory, 'data')
  await exec(path.join(bin, 'initdb'), ['-D', data, '-U', 'workspace_test_owner', '--auth-local=trust', '--auth-host=reject', '--encoding=UTF8', '--locale=C'], { timeout: 30_000 })
  await writeFile(path.join(data, 'test.conf'), `listen_addresses = ''\nunix_socket_directories = '${directory.replaceAll("'", "''")}'\nunix_socket_permissions = 0700\nmax_connections = 16\nshared_buffers = '32MB'\nfsync = on\n`)
  await exec(path.join(bin, 'pg_ctl'), ['-D', data, '-l', path.join(directory, 'postgres.log'), '-o', `-c config_file=${path.join(data, 'test.conf')}`, '-w', 'start'], { timeout: 30_000 })
  started = true
  const marker = path.join(directory, 'workspace-test.json')
  await writeFile(marker, JSON.stringify({ kind: 'affiliate-workspace-disposable-v1', directory, pid: process.pid }), { mode: 0o600 })
  const env = { ...process.env, WORKSPACE_TEST_PG_MARKER: marker, WORKSPACE_TEST_LAUNCHER_PID: String(process.pid), DATABASE_URL: '', REALTIME_DATABASE_URL: '', PGHOST: '', PGPORT: '', PGUSER: '', PGPASSWORD: '', PGDATABASE: '', PGOPTIONS: '', PGSERVICE: '', PGSERVICEFILE: '', PGSSLMODE: 'disable', PGAPPNAME: 'affiliate-workspace-disposable-test' }
  console.log('Testing against private disposable PostgreSQL (no TCP listener, no production URL).')
  const child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.workspace-postgres.config.ts'], { stdio: 'inherit', env })
  const exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => resolve(code ?? 1)) })
  process.exitCode = exit
}
try { await main() }
catch (error) { console.error(error instanceof Error ? error.message : 'PostgreSQL test failed'); process.exitCode = 1 }
finally { await stop() }
