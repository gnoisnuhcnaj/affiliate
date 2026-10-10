import type { AutomateTool } from './types'

/** Public capabilities only; credentials and HTTP factories belong to registry.ts. */
export type AutomateToolMetadata = Pick<AutomateTool, 'id' | 'label' | 'platforms' | 'autoPublishablePlatforms' | 'supportsComments' | 'envKeys'>

export const POSTNIFY_METADATA: AutomateToolMetadata = {
  id: 'postnify',
  label: 'PostNify',
  platforms: ['threads', 'facebook', 'tiktok'],
  autoPublishablePlatforms: ['threads', 'facebook'],
  supportsComments: false,
  envKeys: { apiKey: 'POSTNIFY_API_KEY', apiUrl: 'POSTNIFY_API_URL' },
}

export const PROVIDER_METADATA: readonly AutomateToolMetadata[] = [POSTNIFY_METADATA]

export function autoPublishablePlatforms(): string[] {
  return [...new Set(PROVIDER_METADATA.flatMap((provider) => [...provider.autoPublishablePlatforms]))].sort()
}

export function someProviderSupportsComment(): boolean {
  return PROVIDER_METADATA.some((provider) => provider.supportsComments)
}
