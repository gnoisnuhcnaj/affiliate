// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { DeploymentVersionWatcher } from '@/components/deployment-version-watcher'
import {
  RELOAD_GUARD_WINDOW_MS,
  canAutoReloadForDeployment,
  isChunkLoadFailureMessage,
  isUserBusyEditing,
  markAutoReloadForDeployment,
  normalizeDeploymentId,
  readBootDeploymentId,
} from '@/lib/deployment-version'

const sonner = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('sonner', () => ({ toast: sonner.toast }))

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-dpl-id')
  window.sessionStorage.clear()
  vi.restoreAllMocks()
  sonner.toast.mockReset()
})

describe('deployment-version helpers', () => {
  it('validates deployment IDs and prefers <html data-dpl-id>', () => {
    expect(normalizeDeploymentId('')).toBeNull()
    expect(normalizeDeploymentId('bad id with spaces')).toBeNull()
    expect(normalizeDeploymentId('dpl_9f4a2c8e1b0d73e5')).toBe('dpl_9f4a2c8e1b0d73e5')

    document.documentElement.setAttribute('data-dpl-id', 'dpl_from_html_01')
    expect(readBootDeploymentId(document, 'dpl_fallback_02')).toBe('dpl_from_html_01')

    document.documentElement.removeAttribute('data-dpl-id')
    expect(readBootDeploymentId(document, 'dpl_fallback_02')).toBe('dpl_fallback_02')
  })

  it('detects active editing, unsent drafts, frame annotations, and open modals', () => {
    document.body.innerHTML = '<div><input type="text" value="filter-only" /></div>'
    expect(isUserBusyEditing(document)).toBe(false)

    const input = document.querySelector('input')!
    input.focus()
    expect(isUserBusyEditing(document)).toBe(true)
    input.blur()
    expect(isUserBusyEditing(document)).toBe(false)

    document.body.innerHTML = '<textarea>Halo kak, bagian hook perlu revisi</textarea>'
    expect(isUserBusyEditing(document)).toBe(true)

    document.body.innerHTML = '<div data-prevent-auto-reload="true"></div>'
    expect(isUserBusyEditing(document)).toBe(true)

    document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>'
    expect(isUserBusyEditing(document)).toBe(true)
  })

  it('guards against repeated auto-reloads for the same deployment ID', () => {
    const t0 = 1_000_000
    expect(canAutoReloadForDeployment(window.sessionStorage, 'dpl_new_01', t0)).toBe(true)
    markAutoReloadForDeployment(window.sessionStorage, 'dpl_new_01', t0)
    expect(canAutoReloadForDeployment(window.sessionStorage, 'dpl_new_01', t0 + 5_000)).toBe(false)
    expect(canAutoReloadForDeployment(window.sessionStorage, 'dpl_new_02', t0 + 5_000)).toBe(true)
    expect(
      canAutoReloadForDeployment(
        window.sessionStorage,
        'dpl_new_01',
        t0 + RELOAD_GUARD_WINDOW_MS + 1,
      ),
    ).toBe(true)
  })

  it('matches chunk load failure messages', () => {
    expect(isChunkLoadFailureMessage('ChunkLoadError: Loading chunk 412 failed.')).toBe(true)
    expect(
      isChunkLoadFailureMessage('TypeError: Failed to fetch dynamically imported module'),
    ).toBe(true)
    expect(isChunkLoadFailureMessage('Network timeout on /api/tasks')).toBe(false)
  })
})

describe('DeploymentVersionWatcher', () => {
  it('stays inert in local development when no deployment ID exists', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<DeploymentVersionWatcher initialDeploymentId={null} />)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('silently reloads on tab focus when a new release is live and user is idle', async () => {
    document.documentElement.setAttribute('data-dpl-id', 'dpl_old_0001')
    const reloadSpy = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ deploymentId: 'dpl_new_0002' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    render(
      <DeploymentVersionWatcher
        minCheckIntervalMs={0}
        reloadPage={reloadSpy}
      />,
    )

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1)
    })
    expect(sonner.toast).not.toHaveBeenCalled()
  })

  it('defers reload and shows an update toast while user has an unsent draft, then reloads once clear', async () => {
    document.documentElement.setAttribute('data-dpl-id', 'dpl_old_0001')
    const draftBox = document.createElement('textarea')
    draftBox.value = 'Draft revisi yang belum dikirim'
    document.body.appendChild(draftBox)

    const reloadSpy = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ deploymentId: 'dpl_new_0002' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    render(
      <DeploymentVersionWatcher
        minCheckIntervalMs={0}
        reloadPage={reloadSpy}
      />,
    )

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => {
      expect(sonner.toast).toHaveBeenCalledTimes(1)
    })
    expect(reloadSpy).not.toHaveBeenCalled()
    expect(sonner.toast.mock.calls[0]?.[0]).toBe('Versi baru aplikasi tersedia')

    // Once user finishes sending the draft and focuses again, it auto-reloads cleanly.
    draftBox.value = ''
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => {
      expect(reloadSpy).toHaveBeenCalledTimes(1)
    })
  })
})
