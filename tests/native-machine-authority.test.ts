import { expect, it } from 'vitest'
import { handleAuthorizedNativeConnector } from '@/lib/agent-mcp/native-machine-authority'
import type { DbConnection } from '@/db'

it('rejects absent machine credentials before touching either pool', async () => {
  const response = await handleAuthorizedNativeConnector(new Request('https://example.test/machine', {method:'POST',body:'{}'}),{machineDb:{} as DbConnection,authorityDb:{} as DbConnection,origin:'https://example.test'})
  expect(response.status).toBe(401)
})
it('fails closed when caller supplies the same database object for both roles', async () => {
  const db={} as DbConnection
  const request=new Request('https://example.test/machine',{method:'POST',headers:{authorization:`Bearer wbridge_${'a'.repeat(21)}_${'b'.repeat(43)}`},body:'{}'})
  expect((await handleAuthorizedNativeConnector(request,{machineDb:db,authorityDb:db,origin:'https://example.test'})).status).toBe(503)
})
