// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AgentGrantList, type AgentGrantRow } from '@/components/agent-grant-list'
import { AGENT_NEVER_EXPIRES_AT } from '@/lib/agent-auth/durations'

afterEach(cleanup)

const grants: AgentGrantRow[] = [
  { id: 'grant-a', clientName: 'Workspace Reader', workspaceName: 'Ruang Utama', deviceNames: ['Android Kantor', 'Android Uji'], scope: 'devices:read', expiresAt: '2026-12-17T12:00:00.000Z' },
  { id: 'grant-b', clientName: 'Control Client', workspaceName: 'Ruang Cadangan', deviceNames: [], scope: 'devices:control', expiresAt: '2026-12-18T12:00:00.000Z' },
  { id: 'grant-c', clientName: 'Antigravity Mobile', workspaceName: 'Ruang Utama', deviceNames: ['S22 milik Abang'], scope: 'devices:control', expiresAt: AGENT_NEVER_EXPIRES_AT },
]

describe('AgentGrantList', () => {
  it('renders scoped grant rows and an empty state', () => {
    const onRevoke = vi.fn().mockResolvedValue(undefined)
    const { rerender } = render(<AgentGrantList grants={grants} onRevoke={onRevoke} />)
    expect(screen.getByText('Agent yang terhubung')).toBeTruthy()
    expect(screen.getByText('Workspace Reader')).toBeTruthy()
    expect(screen.getByText(/Android Kantor, Android Uji/)).toBeTruthy()
    expect(screen.getByText('Baca status')).toBeTruthy()
    expect(screen.getAllByText('Kontrol HP')).toHaveLength(2)
    expect(screen.getByText(/Tidak ada perangkat/)).toBeTruthy()
    expect(screen.getByText('S22 milik Abang · Tanpa batas waktu (sampai dicabut)')).toBeTruthy()
    expect(screen.queryByText(/9999/)).toBeNull()
    rerender(<AgentGrantList grants={[]} onRevoke={onRevoke} />)
    expect(screen.getByText('Belum ada agent yang terhubung.')).toBeTruthy()
  })

  it('requires AlertDialog confirmation before calling revoke for the selected grant', async () => {
    const onRevoke = vi.fn().mockResolvedValue(undefined)
    render(<AgentGrantList grants={grants} onRevoke={onRevoke} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Cabut' })[0])

    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(screen.getByText(/Akses Workspace Reader di Ruang Utama akan langsung dihentikan\./)).toBeTruthy()
    expect(onRevoke).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cabut akses' }))

    await waitFor(() => expect(onRevoke).toHaveBeenCalledWith('grant-a'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('keeps the confirmation open and hides callback details when revoke fails', async () => {
    const onRevoke = vi.fn().mockRejectedValue(new Error('private callback details'))
    render(<AgentGrantList grants={grants} onRevoke={onRevoke} />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Cabut' })[0])
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: 'Cabut akses' }))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(screen.getByText('Akses belum dicabut. Coba lagi.')).toBeTruthy()
    expect(screen.queryByText('private callback details')).toBeNull()
  })
})
