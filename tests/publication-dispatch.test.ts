import { describe, expect, it } from 'vitest'
import { availabilityForRow, COMMENT_AUTOMATION_SUPPORTED } from '@/lib/publication-dispatch'

/**
 * The auto button's truth table. Every "red" case here is a case where pressing
 * the button would either fail late or publish through the wrong identity.
 */

const row = {
  platform: 'threads',
  accountId: 'acc-1',
  status: 'pending',
  integrationId: 'int-1',
  connectionStatus: 'connected',
  integrationPlatform: 'threads',
}

describe('availabilityForRow', () => {
  it('is red when the engine has no key at all', () => {
    const result = availabilityForRow(row, false)

    expect(result.ready).toBe(false)
    expect(result.reasonCode).toBe('engine_unconfigured')
  })

  it('is red for Shopee with an explanation, not a generic error', () => {
    const result = availabilityForRow({ ...row, platform: 'shopee' }, true)

    expect(result.ready).toBe(false)
    expect(result.reasonCode).toBe('platform_unsupported')
    expect(result.reason).toContain('Shopee')
  })

  it('is red when the account has no integration mapping', () => {
    const result = availabilityForRow({ ...row, integrationId: null }, true)

    expect(result.ready).toBe(false)
    expect(result.reasonCode).toBe('account_unlinked')
  })

  it('is red when the mapped integration belongs to another platform', () => {
    const result = availabilityForRow({ ...row, integrationPlatform: 'tiktok' }, true)

    // Posting here would send the content through the wrong identity.
    expect(result.ready).toBe(false)
    expect(result.reasonCode).toBe('account_mismatch')
  })

  it('is red when the connection was never verified', () => {
    const result = availabilityForRow({ ...row, connectionStatus: 'unknown' }, true)

    expect(result.ready).toBe(false)
    expect(result.reasonCode).toBe('connection_unverified')
    expect(result.reason).toContain('belum pernah diperiksa')
  })

  it('is red when the connection is broken', () => {
    const result = availabilityForRow({ ...row, connectionStatus: 'broken' }, true)

    expect(result.ready).toBe(false)
    expect(result.reason).toContain('terputus')
  })

  it('is green for a connected Threads account, but only for the main post', () => {
    const result = availabilityForRow(row, true)

    expect(result.ready).toBe(true)
    expect(result.supportedStages).toBe('main')
    // The provider exposes no comment endpoint, so promising both would be a lie.
    expect(COMMENT_AUTOMATION_SUPPORTED).toBe(false)
  })

  it('stays red for a completed row only through status, never by hiding readiness', () => {
    const pending = availabilityForRow(row, true)
    const completed = availabilityForRow({ ...row, status: 'completed' }, true)

    // Readiness describes the connection, not the work: the UI disables the
    // button for finished work separately, so the reason must not claim the
    // account is disconnected.
    expect(pending.ready).toBe(true)
    expect(completed.ready).toBe(true)
    expect(completed.reasonCode).toBe(pending.reasonCode)
  })
})
