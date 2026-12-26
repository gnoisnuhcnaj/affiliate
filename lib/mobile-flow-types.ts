import type {
  FlowMetrics,
  FlowStepStatus,
  MobileFlowKind,
  MobileFlowStep,
} from '@/connector/protocol/mobile-flow'
import type { MobileMcpPlatform } from '@/lib/device-slot-types'

/** One row of the step list people follow on the website. */
export interface FlowRunStep {
  id: string
  title: string
  status: FlowStepStatus
  message?: string
  at?: string
}

export type FlowRunMode = 'learn' | 'test' | 'live'
/** `stalled` is derived on read: the run is still open but nobody reported for a while. */
export type FlowRunStatus = 'queued' | 'running' | 'stalled' | 'passed' | 'failed' | 'cancelled'

export interface FlowRunView {
  id: string
  mode: FlowRunMode
  status: FlowRunStatus
  flowId: string | null
  steps: FlowRunStep[]
  metrics: FlowMetrics | null
  message: string | null
  screenshotKey: string | null
  /** The Content the run worked on; the link exists only for a post that is already live. */
  post: { contentCode: string | null; link: string | null } | null
  /** An upload lesson waits until its example video is on the phone. */
  mediaReady: boolean
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

export interface FlowVersionView {
  id: string
  version: number
  status: 'draft' | 'active' | 'archived'
  steps: MobileFlowStep[]
  note: string | null
  createdBy: string
  createdAt: string
  testedAt: string | null
  activatedAt: string | null
  activatedBy: string | null
  lastSuccessAt: string | null
  broken: { stepId: string; message: string | null; at: string } | null
}

export interface DeviceFlowView {
  deviceId: string
  platform: MobileMcpPlatform
  kind: MobileFlowKind
  /** Newest first. */
  versions: FlowVersionView[]
  /** The run worth showing: an open one, else the most recent finished one. */
  run: FlowRunView | null
}

export function activeFlowVersion(flow: DeviceFlowView | undefined): FlowVersionView | null {
  return flow?.versions.find((version) => version.status === 'active') ?? null
}

/** Whether the browser should keep refreshing because something is still moving. */
export function isFlowRunOpen(run: FlowRunView | null | undefined): boolean {
  return run?.status === 'queued' || run?.status === 'running'
}
