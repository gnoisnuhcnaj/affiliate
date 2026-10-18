/** Safe provider readback values: no credentials, only publication identity and metrics. */
export interface BufferPostSummary {
  id: string
  channelId: string
  organizationId: string
  text: string
  status: string
  createdAt: string
  sentAt: string | null
  externalLink: string | null
  assets: { source: string; type: string; mimeType: string }[]
}
export interface BufferMetric { type: string; name: string; value: number; unit: string }
export interface BufferReadTarget { apiKey: string; organizationId: string; channelId: string }
