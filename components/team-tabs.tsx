'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TeamPanel } from './team-panel'
import { CreatorPortalManagementPanel } from './creator-portal-management-panel'
import { useCurrentUser } from '@/hooks/use-current-user'
import { hasPagePermission } from '@/lib/pages'

export function TeamTabs() {
  const { user } = useCurrentUser()
  const canView = !!user && hasPagePermission(user, '/team', 'view')
  return (
    <Tabs defaultValue="staff" className="flex flex-col gap-4">
      <h2 className="text-2xl font-semibold tracking-tight">Team</h2>
      <TabsList variant="line">
        <TabsTrigger value="staff">Staff</TabsTrigger>
        {canView && <TabsTrigger value="creator">Creator</TabsTrigger>}
      </TabsList>
      <TabsContent value="staff" className="flex flex-col gap-4"><TeamPanel title="" /></TabsContent>
      {canView && <TabsContent value="creator" className="flex flex-col gap-4"><CreatorPortalManagementPanel /></TabsContent>}
    </Tabs>
  )
}
