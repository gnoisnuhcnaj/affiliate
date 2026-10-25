import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

describe('canonical Creator Space route contracts', () => {
  it('exports every legacy HTTP method and literal route configuration', () => {
    const pairs = [
      ['events', 'freelance/events'], ['review/events', 'freelance-review/events'],
      ['review/[id]/import-media', 'freelance-review/[id]/import-media'],
      ['review/[id]/register-content', 'freelance-review/[id]/register-content'],
      ['submissions', 'freelance/submissions'], ['submissions/[id]/messages', 'freelance/submissions/[id]/messages'],
      ['auth/login', 'freelance/auth/login'], ['auth/logout', 'freelance/auth/logout'],
      ['profiles', 'freelancers'], ['profiles/[id]/password', 'freelancers/[id]/password'],
    ]
    for (const [next, old] of pairs) {
      const source = readFileSync(new URL(`../app/api/${old}/route.ts`, import.meta.url), 'utf8')
      const canonical = readFileSync(new URL(`../app/api/creator-space/${next}/route.ts`, import.meta.url), 'utf8')
      for (const [, method] of source.matchAll(/export (?:async )?function (GET|POST|PATCH|DELETE|PUT)\(/g)) expect(canonical, next).toMatch(new RegExp(`export (?:async )?function ${method}\\(`))
      for (const [config] of source.matchAll(/export const (?:runtime|dynamic|maxDuration) = [^\n]+/g)) expect(canonical, next).toContain(config)
    }
  })
})
