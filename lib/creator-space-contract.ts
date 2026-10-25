/** Translate only legacy DTO keys; SQL names and signed/session values stay unchanged. */
const canonicalKeys: Record<string, string> = {
  freelancerProfileId: 'creatorProfileId', freelancerName: 'creatorName', freelancerNumber: 'creatorNumber', freelancerCode: 'creatorCode', freelancers: 'creatorProfiles',
}
function translate(value: unknown, keys: Record<string, string>): unknown {
  if (Array.isArray(value)) return value.map(item => translate(item, keys))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [keys[key] ?? key, key === 'kind' && item === 'freelancer' && keys === canonicalKeys ? 'creator' : translate(item, keys)]))
}
export function canonicalCreatorSpaceDto(value: unknown): unknown { return translate(value, canonicalKeys) }
export function legacyCreatorSpaceDto(value: unknown): unknown { return translate(value, Object.fromEntries(Object.entries(canonicalKeys).map(([old, next]) => [next, old]))) }

/** Preserve status, cookies and security headers; SSE and empty bodies pass through untouched. */
export async function canonicalCreatorSpaceResponse(response: Response): Promise<Response> {
  if (!response.headers.get('content-type')?.includes('application/json')) return response
  const body: unknown = await response.json()
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(JSON.stringify(canonicalCreatorSpaceDto(body)), { status: response.status, statusText: response.statusText, headers })
}
