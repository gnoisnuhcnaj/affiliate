import { describe, expect, it } from 'vitest'
import { agentBoundaryViolation } from '../scripts/check-agent-boundary.mjs'

describe('permanent checkout agent boundary', () => {
  it('blocks worktree isolation before spawning an agent', () => {
    expect(agentBoundaryViolation({ tool_name: 'Agent', tool_input: { isolation: 'worktree' } })).toContain('Hapus parameter isolation')
    expect(agentBoundaryViolation({ tool_name: 'Task', tool_input: { isolation: 'worktree' } })).not.toBeNull()
  })
  it('does not block ordinary agents or unrelated tools', () => {
    expect(agentBoundaryViolation({ tool_name: 'Agent', tool_input: {} })).toBeNull()
    expect(agentBoundaryViolation({ tool_name: 'Bash', tool_input: { isolation: 'worktree' } })).toBeNull()
  })
})
