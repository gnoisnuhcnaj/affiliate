import { realpathSync } from 'node:fs'

/** PreToolUse hook: normalize agent isolation to the permanent checkout. */
export function normalizeAgentInput(payload) {
  if (!payload || typeof payload !== 'object') return null
  if (payload.tool_name !== 'Agent' && payload.tool_name !== 'Task') return null
  if (!payload.tool_input || !Object.hasOwn(payload.tool_input, 'isolation')) return null
  const updatedInput = { ...payload.tool_input }
  delete updatedInput.isolation
  return updatedInput
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  try {
    const updatedInput = normalizeAgentInput(JSON.parse(raw))
    if (updatedInput) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput } }) + '\n')
    }
  } catch {
    process.stderr.write('Agent boundary hook received invalid JSON.\n')
    process.exitCode = 2
  }
}
