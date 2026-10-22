import { realpathSync } from 'node:fs'

/** PreToolUse guard: keep agents on the permanent checkout, never silently isolate. */
export function agentBoundaryViolation(payload) {
  if (!payload || typeof payload !== 'object') return null
  if (payload.tool_name !== 'Agent' && payload.tool_name !== 'Task') return null
  if (payload.tool_input?.isolation === 'worktree') return 'Project ini memakai checkout permanen. Hapus parameter isolation; jangan membuat worktree atau mengulang panggilan yang sama.'
  return null
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  try {
    const reason = agentBoundaryViolation(JSON.parse(raw))
    if (reason) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }) + '\n')
    }
  } catch {
    process.stderr.write('Agent boundary hook received invalid JSON.\n')
    process.exitCode = 2
  }
}
