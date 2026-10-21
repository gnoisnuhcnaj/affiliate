'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TeamPanel } from './team-panel'
import { FreelancerManagementPanel } from './freelancer-management-panel'
import { useCurrentUser } from '@/hooks/use-current-user'

export function TeamTabs() {
  const { user } = useCurrentUser()
  const isAdmin = user?.role === 'admin'
  return (
    <Tabs defaultValue="staff" className="flex flex-col gap-4">
      <h2 className="text-2xl font-semibold tracking-tight">Team</h2>
      <TabsList variant="line">
        <TabsTrigger value="staff">Staff</TabsTrigger>
        {isAdmin && <TabsTrigger value="freelance">Creator</TabsTrigger>}
      </TabsList>
      <TabsContent value="staff" className="flex flex-col gap-4"><TeamPanel title="" /></TabsContent>
      {isAdmin && <TabsContent value="freelance" className="flex flex-col gap-4"><FreelancerManagementPanel /></TabsContent>}
    </Tabs>
  )
}
