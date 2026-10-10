import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/** Inspect runtime imports; TypeScript-only dependencies do not enter a browser bundle. */
function runtimeGraph(entry: string): Set<string> {
  const root = process.cwd()
  const found = new Set<string>()
  function visit(filename: string) {
    if (found.has(filename)) return
    found.add(filename)
    const source = readFileSync(filename, 'utf8')
    for (const match of source.matchAll(/import\s+([^;]*?)\s+from\s+['"]([^'"]+)['"]/g)) {
      const clause = match[1].trim()
      if (clause.startsWith('type ')) continue
      if (clause.startsWith('{') && clause.slice(1, -1).split(',').filter((part) => part.trim()).every((part) => part.trim().startsWith('type '))) continue
      const specifier = match[2]
      const base = specifier.startsWith('@/') ? path.join(root, specifier.slice(2)) : specifier.startsWith('.') ? path.resolve(path.dirname(filename), specifier) : null
      if (!base) continue
      const resolved = [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find(existsSync)
      if (resolved) visit(resolved)
    }
  }
  visit(path.join(root, entry))
  return new Set([...found].map((file) => path.relative(root, file)))
}

describe('browser-safe publishing rules', () => {
  it('keeps credential crypto, provider HTTP factories and database runtime outside Content client imports', () => {
    const graph = runtimeGraph('components/content-view-switcher.tsx')
    for (const serverFile of ['lib/crypto.ts', 'lib/automate-tools/credentials.ts', 'lib/automate-tools/postnify.ts', 'db/index.ts']) {
      expect(graph.has(serverFile), serverFile).toBe(false)
    }
  })
})
