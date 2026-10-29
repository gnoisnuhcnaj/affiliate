import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

function runHook(payload: unknown) {
  return spawnSync(process.execPath, ['scripts/check-agent-boundary.mjs'], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
  })
}

describe('permanent checkout agent boundary', () => {
  for (const tool of ['Agent', 'Task']) {
    for (const isolation of ['worktree', 'remote']) {
      it(`removes ${isolation} isolation from ${tool} without bypassing permissions`, () => {
        const input = { description: 'Implement milestone', prompt: 'Keep changes surgical', subagent_type: 'executor', effort: 'max', isolation }
        const result = runHook({ tool_name: tool, tool_input: input })
        expect(result.status).toBe(0)
        expect(result.stderr).toBe('')
        expect(JSON.parse(result.stdout)).toEqual({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            updatedInput: { description: input.description, prompt: input.prompt, subagent_type: input.subagent_type, effort: input.effort },
          },
        })
      })
    }
  }

  it('leaves ordinary agents and unrelated tools unchanged', () => {
    for (const payload of [
      { tool_name: 'Agent', tool_input: {} },
      { tool_name: 'Bash', tool_input: { isolation: 'worktree' } },
      null,
    ]) {
      const result = runHook(payload)
      expect(result.status).toBe(0)
      expect(result.stdout).toBe('')
      expect(result.stderr).toBe('')
    }
  })

  it('rejects invalid JSON', () => {
    const result = spawnSync(process.execPath, ['scripts/check-agent-boundary.mjs'], { input: '{', encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('invalid JSON')
  })
})
