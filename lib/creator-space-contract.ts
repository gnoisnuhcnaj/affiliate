/** Legacy HTTP DTO translation only; never rewrite SQL, credentials, or arbitrary strings. */
const canonicalKeys: Record<string, string> = {
  freelancerProfileId: 'creatorProfileId', freelancerName: 'creatorName', freelancerNumber: 'creatorNumber', freelancerCode: 'creatorCode', freelancers: 'creatorProfiles', freelancerId: 'creatorProfileId',
}
const legacyKeys: Record<string, string> = {
  creatorProfileId: 'freelancerProfileId', creatorName: 'freelancerName', creatorNumber: 'freelancerNumber', creatorCode: 'freelancerCode', creatorProfiles: 'freelancers',
}
function translate(value: unknown, canonical: boolean): unknown {
  if (Array.isArray(value)) return value.map(item => translate(item, canonical))
  if (!value || typeof value !== 'object') return value
  const keys = canonical ? canonicalKeys : legacyKeys
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    // Message rows historically used freelancerId, while submissions used freelancerProfileId.
    const mapped = !canonical && key === 'creatorProfileId' && 'sourceRevisionId' in value ? 'freelancerId' : keys[key] ?? key
    if (Object.hasOwn(result, mapped)) throw new Error('Kontrak Creator Space ambigu')
    result[mapped] = (key === 'kind' || key === 'authorKind') && item === (canonical ? 'freelancer' : 'creator') ? (canonical ? 'creator' : 'freelancer') : translate(item, canonical)
  }
  return result
}
export function canonicalCreatorSpaceDto(value: unknown): unknown { return translate(value, true) }
export function legacyCreatorSpaceDto(value: unknown): unknown { return translate(value, false) }
async function mapResponse(response: Response, canonical: boolean): Promise<Response> {
  if (!response.headers.get('content-type')?.includes('application/json') || response.status === 204 || response.status === 304) return response
  const body: unknown = await response.clone().json()
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(JSON.stringify(translate(body, canonical)), { status: response.status, statusText: response.statusText, headers })
}
export function canonicalCreatorSpaceResponse(response: Response): Promise<Response> { return mapResponse(response, true) }
export function legacyCreatorSpaceResponse(response: Response): Promise<Response> { return mapResponse(response, false) }
