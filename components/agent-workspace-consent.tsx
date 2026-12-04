'use client'

import { useState } from 'react'
import { Building2, Info } from 'lucide-react'
import { AgentConsentFlow } from '@/components/agent-consent-flow'
import { Alert, AlertDescription } from '@/components/reui/alert'
import { IconTile } from '@/components/reui/icon-tile'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

/** Accept only workspace choices provided by the authenticated server. */
export function AgentWorkspaceConsent({
  workspaces,
}: {
  workspaces: ReadonlyArray<{ id: string; name: string }>
}) {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const selected = workspaces.length === 1
    ? workspaces[0]
    : workspaces.find(workspace => workspace.id === workspaceId)

  if (selected) {
    return (
      <AgentConsentFlow
        key={selected.id}
        endpoint={`/api/workspaces/${encodeURIComponent(selected.id)}/agent-access`}
      />
    )
  }

  return (
    <Card className="mx-auto w-full min-w-0 max-w-md">
      <CardHeader>
        <CardTitle>Pilih workspace</CardTitle>
        <CardDescription>Pilih workspace untuk meninjau izin perangkat.</CardDescription>
      </CardHeader>
      <CardContent className="min-w-0">
        {workspaces.length === 0 ? (
          <Alert variant="info">
            <Info aria-hidden="true" />
            <AlertDescription>Tidak ada workspace yang dapat diakses dari sesi ini.</AlertDescription>
          </Alert>
        ) : (
          <div className="flex min-w-0 flex-col gap-2">
            {workspaces.map(workspace => (
              <Button
                key={workspace.id}
                type="button"
                variant="outline"
                className="h-auto min-h-11 w-full justify-start gap-3 px-3 py-2 text-left whitespace-normal break-words"
                onClick={() => setWorkspaceId(workspace.id)}
              >
                <IconTile aria-hidden="true" size="xs" variant="outline" className="text-muted-foreground">
                  <Building2 />
                </IconTile>
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
              </Button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
