import type { AutomateTool } from './types'

/** Public capabilities only; credentials and HTTP factories belong to registry.ts. */
export type AutomateToolMetadata = Pick<AutomateTool, 'id' | 'label' | 'platforms' | 'autoPublishablePlatforms' | 'supportsComments' | 'envKeys' | 'authMethod' | 'logo'> & { supportsThreadsBundle?: boolean }

export const POSTNIFY_METADATA: AutomateToolMetadata = {
  id: 'postnify',
  label: 'PostNify',
  authMethod: 'device_grant',
  logo: '/platform/postnify.svg',
  platforms: ['threads', 'facebook', 'tiktok'],
  autoPublishablePlatforms: ['threads', 'facebook'],
  supportsComments: false,
  envKeys: { apiKey: 'POSTNIFY_API_KEY', apiUrl: 'POSTNIFY_API_URL' },
}

export const BUFFER_METADATA: AutomateToolMetadata = {
  id: 'buffer', label: 'Buffer', authMethod: 'api_key', logo: '/platform/buffer.svg',
  platforms: ['threads', 'facebook'], autoPublishablePlatforms: ['threads', 'facebook'],
  supportsComments: false, supportsThreadsBundle: true, envKeys: { apiKey: 'BUFFER_API_KEY' },
}

export const PROVIDER_METADATA: readonly AutomateToolMetadata[] = [POSTNIFY_METADATA, BUFFER_METADATA]

export function providerMetadata(id: string): AutomateToolMetadata | null {
  return PROVIDER_METADATA.find((provider) => provider.id === id) ?? null
}

export function autoPublishablePlatforms(): string[] {
  return [...new Set(PROVIDER_METADATA.flatMap((provider) => [...provider.autoPublishablePlatforms]))].sort()
}

export function someProviderSupportsComment(): boolean {
  return PROVIDER_METADATA.some((provider) => provider.supportsComments)
}
