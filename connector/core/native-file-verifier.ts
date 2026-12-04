import path from 'node:path'
import { lstat, realpath, access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { nativeFileIdentity } from '../protocol/native-resources'
import type { VerifyNativeFile } from './native-resource-policy'

/** Local host-only verification; the server cannot verify Windows filesystem ownership.
 * Roots are provisioned by the trusted host, not supplied by a tool call. No file is created,
 * copied, deleted or opened for writing. OS permissions remain authoritative at native execution.
 * This narrows traversal/reparse attacks but cannot make a path check atomic with upstream IO;
 * roots must have private ACLs so other users cannot swap parents after this observation.
 */
export function createNativeFileVerifier(options: { cwd: string; privateRoots: readonly string[] }): VerifyNativeFile {
  const platform = process.platform === 'win32' ? 'win32' : 'posix'
  const cwd = path.resolve(options.cwd)
  if (!path.isAbsolute(options.cwd) || !options.privateRoots.length) throw new Error('Private absolute native file roots required')
  const roots = options.privateRoots.map(root => {
    if (!path.isAbsolute(root) || path.parse(root).root === path.resolve(root)) throw new Error('Unsafe native file root')
    return nativeFileIdentity(root, cwd, platform)
  })
  return async (file, identity) => {
    const resolved = nativeFileIdentity(file.path, cwd, platform)
    if (resolved !== identity) throw new Error('Native file identity changed')
    const root = roots.find(candidate => {
      const relative = path.relative(candidate, resolved)
      return relative !== '' && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)
    })
    if (!root) throw new Error('Native file is outside private host roots')
    const parts = path.relative(path.parse(resolved).root, resolved).split(path.sep)
    let current = path.parse(resolved).root
    for (const [index, part] of parts.entries()) {
      current = path.join(current, part)
      const last = index === parts.length - 1
      let stat
      try { stat = await lstat(current) }
      catch (error) {
        if (last && file.mode === 'write' && (error as NodeJS.ErrnoException).code === 'ENOENT') {
          await access(path.dirname(current), constants.W_OK)
          return
        }
        throw new Error('Native file or parent unavailable')
      }
      if (stat.isSymbolicLink()) throw new Error('Native file reparse or symlink denied')
      const actual = nativeFileIdentity(await realpath(current), cwd, platform)
      if (actual !== nativeFileIdentity(current, cwd, platform)) throw new Error('Native file resolves through another host path')
      if (!last && !stat.isDirectory()) throw new Error('Native file parent is not a directory')
      if (last) {
        if (!stat.isFile() && !(file.mode === 'read' && stat.isDirectory())) throw new Error('Unsupported native file type')
        await access(current, file.mode === 'read' ? constants.R_OK : constants.W_OK)
      }
    }
  }
}
