import path from 'node:path'

/** Local-development override only; production driver selection remains in db/index.ts. */
export function pgliteDirectory(cwd: string, override?: string) {
  if (!override?.trim()) return path.join(cwd, 'data', 'pg')
  const directory = override.trim()
  if (!path.isAbsolute(directory) || path.parse(directory).root === path.resolve(directory)) throw new Error('PGLITE_DATA_DIR harus direktori absolut, bukan root filesystem')
  return path.resolve(directory)
}
