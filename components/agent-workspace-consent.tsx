'use client'

import { useState } from 'react'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { Button } from '@/components/ui/button'
import { FieldDescription, FieldGroup, FieldSet, FieldLegend } from '@/components/ui/field'

/** Accept only workspace choices provided by the authenticated server. */
export function AgentWorkspaceConsent({ workspaces }: { workspaces: ReadonlyArray<{ id: string; name: string }> }) {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const selected = workspaces.find(workspace => workspace.id === workspaceId)
  if (selected) return <AgentConsentFlow key={selected.id} endpoint={`/api/workspaces/${encodeURIComponent(selected.id)}/agent-access`} />

  return <FieldSet className="mx-auto w-full max-w-lg">
    <FieldLegend>Pilih workspace untuk akses agent</FieldLegend>
    <FieldDescription>Permintaan belum memberikan akses. Pilih workspace untuk meninjau izin perangkat.</FieldDescription>
    {workspaces.length === 0 ? <FieldDescription>Tidak ada workspace yang dapat diakses dari sesi ini.</FieldDescription> : <FieldGroup>
      {workspaces.map(workspace => <Button key={workspace.id} type="button" variant="outline" className="h-auto min-h-8 whitespace-normal break-words" onClick={() => setWorkspaceId(workspace.id)}>{workspace.name}</Button>)}
    </FieldGroup>}
  </FieldSet>
}
