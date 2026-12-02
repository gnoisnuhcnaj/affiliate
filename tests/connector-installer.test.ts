import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { connectorInstallerDownload, connectorInstallerVersion } from '@/lib/connector-installer'

beforeEach(() => {
  for (const [key, value] of Object.entries({ VERSION: '1.2.3', BUCKET: 'private-releases', ENDPOINT: 'https://storage.example.test', ACCESS_KEY_ID: 'fixture', SECRET_ACCESS_KEY: 'fixture' })) vi.stubEnv(`CONNECTOR_RELEASE_${key}`, value)
})
afterEach(() => vi.unstubAllEnvs())
it('signs a fixed versioned Windows installer for two minutes without fetching it', async () => {
  expect(connectorInstallerVersion()).toBe('1.2.3')
  const url = new URL((await connectorInstallerDownload())!)
  expect(url.pathname).toBe('/windows/1.2.3/Affiliate-Phone-Connector-1.2.3-win-x64.exe')
  expect(url.searchParams.get('X-Amz-Expires')).toBe('120')
  expect(url.searchParams.get('response-content-disposition')).toContain('attachment;')
})
it('offers no download for an unconfigured or invalid release', async () => {
  vi.stubEnv('CONNECTOR_RELEASE_VERSION','../pilot')
  expect(connectorInstallerVersion()).toBeNull()
  expect(await connectorInstallerDownload()).toBeNull()
})
