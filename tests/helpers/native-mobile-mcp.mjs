// Synthetic upstream contract. No package downloads, device access, or network calls.
import readline from 'node:readline'

const tools = [
  { name: 'mobile_list_available_devices', description: 'Native device inventory', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'mobile_install_app', inputSchema: { type: 'object', properties: { device: { type: 'string' }, path: { type: 'string' } }, required: ['device', 'path'] } },
  { name: 'mobile_start_screen_recording', inputSchema: { type: 'object', properties: { device: { type: 'string' }, timeLimit: { type: 'number' } }, required: ['device'] } },
  { name: 'mobile_login_to_cloud_provider', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'mobile_batch_commands', inputSchema: { type: 'object', properties: { device: { type: 'string' }, steps: { type: 'array' } }, required: ['device', 'steps'] } },
  { name: 'mobile_native_future_tool', description: 'Not in the app registry', inputSchema: { type: 'object', properties: { device: { type: 'string' }, nativeOption: { type: 'string', enum: ['unchanged'] } }, required: ['device', 'nativeOption'] }, annotations: { readOnlyHint: true } },
]
const input = readline.createInterface({ input: process.stdin })
input.on('line', line => {
  const request = JSON.parse(line)
  if (!('id' in request)) return
  const send = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\n')
  if (request.method === 'initialize') return send({ protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'native-mobile-fixture', version: '1.0.17' } })
  if (request.method === 'tools/list') return send(request.params?.cursor === 'page-2' ? { tools: tools.slice(3) } : { tools: tools.slice(0, 3), nextCursor: 'page-2' })
  if (request.method !== 'tools/call') return send({})
  if (request.params.name === 'mobile_list_available_devices') return send({ content: [{ type: 'text', text: JSON.stringify({ devices: [{ id: 'IOS-SIMULATOR', platform: 'ios', type: 'simulator', state: 'online' }] }) }] })
  if (request.params.arguments?.nativeOption === 'hang') return
  return send({ isError: request.params.arguments?.nativeOption === 'native-error', content: [{ type: 'text', text: JSON.stringify(request.params) }], structuredContent: { native: true }, _meta: { original: 'preserved' } })
})
