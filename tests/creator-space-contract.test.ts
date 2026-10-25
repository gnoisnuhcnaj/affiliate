import { describe, expect, it } from 'vitest'
import { canonicalCreatorSpaceDto, canonicalCreatorSpaceResponse, legacyCreatorSpaceDto } from '@/lib/creator-space-contract'

describe('Creator Space canonical DTO compatibility', () => {
  it('maps nested legacy fields without changing IDs or employment status', () => {
    const legacy = { submissions: [{ freelancerProfileId: 'profile', freelancerName: 'Name', creatorId: 'person', employmentStatus: 'freelance' }], freelancers: [{ freelancerCode: 'FR-001' }] }
    const canonical = { submissions: [{ creatorProfileId: 'profile', creatorName: 'Name', creatorId: 'person', employmentStatus: 'freelance' }], creatorProfiles: [{ creatorCode: 'FR-001' }] }
    expect(canonicalCreatorSpaceDto(legacy)).toEqual(canonical)
    expect(legacyCreatorSpaceDto(canonical)).toEqual(legacy)
  })
  it('preserves auth cookies, cache controls, errors and stream identity', async () => {
    const response = new Response(JSON.stringify({ freelancers: [] }), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': 'freelance_session=synthetic; HttpOnly' } })
    const mapped = await canonicalCreatorSpaceResponse(response)
    expect(mapped.headers.get('set-cookie')).toContain('freelance_session=synthetic')
    expect(mapped.headers.get('cache-control')).toBe('no-store')
    expect(await mapped.json()).toEqual({ creatorProfiles: [] })
    const stream = new Response('event: resync\ndata: {}\n\n', { headers: { 'content-type': 'text/event-stream' } })
    expect(await canonicalCreatorSpaceResponse(stream)).toBe(stream)
  })
})
