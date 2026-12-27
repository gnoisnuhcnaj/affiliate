// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AgentGrantFlow } from '@/components/agent-grant-flow'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const endpoint = '/api/workspaces/workspace-a/agent-access'
const row = { id: 'grant-a', clientName: 'Workspace Reader', workspaceName: 'Workspace A', deviceNames: ['Android A'], scope: 'devices:read' as const, expiresAt: '2026-12-17T12:00:00.000Z' }

describe('AgentGrantFlow', () => {
  it('loads the same-origin grants and revokes a selected grant before refreshing', async () => {
    let currentGrants = [row]
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (!init?.method || init.method === 'GET') return Response.json({ workspaceName: 'Workspace A', devices: [{ id: 'device-a', name: 'Android A' }], clients: [], grants: currentGrants })
      expect(JSON.parse(String(init.body))).toEqual({ action: 'revoke', delegationId: 'grant-a' })
      currentGrants = []
      return Response.json({ revoked: true })
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<AgentGrantFlow endpoint={endpoint} />)
    expect(await screen.findByText('Workspace Reader')).toBeTruthy()
    expect(screen.getByText(/Android A/)).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cabut' }))
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: 'Cabut akses' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(fetchMock.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET', 'POST', 'GET'])
    expect(await screen.findByText('Belum ada agent yang terhubung.')).toBeTruthy()
  })

  it('rejects a cross-origin endpoint without issuing a fetch', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<AgentGrantFlow endpoint="https://other.invalid/agent-access" />)

    expect(await screen.findByText('Daftar akses agent belum dapat dimuat.')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
