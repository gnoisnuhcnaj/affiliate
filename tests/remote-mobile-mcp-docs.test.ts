import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

describe('remote Mobile MCP release documentation', () => {
  it('distinguishes completed inventory acceptance from unverified native phone control', () => {
    const brief = read('docs/hermes-agent-brief.md')
    expect(brief).toContain('connector 0.1.2 lulus restart')
    expect(brief).toContain('bukan** bukti acceptance OAuth client atau kontrol HP produksi')
    const spec: { openapi: string; info: { description: string }; paths: Record<string, Record<string, { operationId?: string }>> } = JSON.parse(read('docs/openapi.json'))
    expect(spec.openapi).toMatch(/^3\.1\./)
    expect(spec.info.description).toContain('Inventory/status produksi telah diaktifkan')
    const operationIds = Object.values(spec.paths).flatMap(path => Object.values(path).flatMap(operation => operation.operationId ? [operation.operationId] : []))
    expect(new Set(operationIds).size).toBe(operationIds.length)
  })

  it('documents separate native onboarding without claiming production client acceptance', () => {
    const brief = read('docs/hermes-agent-brief.md')
    expect(brief).toContain('UI `/agent-access/native`')
    expect(brief).toContain('audience OAuth kontrol cocok tepat `/api/agent-mcp/native`')
    expect(brief).toContain('actual client interoperability belum diverifikasi')
    expect(read('docs/adr/0073-onboarding-dan-discovery-native-mcp-terpisah.md')).toContain('Pending cookie kontrol terpisah')
  })

  it('keeps agent revocation separate from status-only Windows pairing and hardware acceptance', () => {
    const decision = read('docs/adr/0072-remote-mobile-mcp-dan-izin-kontrol-terpisah.md')
    expect(decision).toContain('Disconnect client tidak menghapus pairing')
    expect(decision).toContain('status-only')
    expect(decision).toContain('bukan aktivasi produksi/customer')
    const acceptance = read('docs/research/remote-mobile-mcp-acceptance.md')
    for (const status of ['passed', 'not tested', 'provider unavailable', 'platform unsupported', 'integration gap']) {
      expect(acceptance).toContain(`**${status}**`)
    }
    expect(acceptance).toContain('server tidak boleh mengarang bukti Windows')
  })

  it('records ADR-0074 DCR, direct long-session control, and full sandboxed catalog without claiming production acceptance', () => {
    const adr = read('docs/adr/0074-dcr-kontrol-langsung-dan-katalog-penuh-mobile-mcp.md')
    expect(adr).toContain('POST /api/agent-mcp/native/register')
    expect(adr).toContain('AGENT_CONTROL_TTL_MS')
    expect(adr).toContain('mobile_list_available_devices')
    expect(adr).toContain('bukan aktivasi produksi/customer')
  })
})
