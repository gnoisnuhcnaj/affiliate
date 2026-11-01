import 'server-only'
import { AutomateToolError, type AutomateToolAccount, type AutomateToolClient, type AutomateToolPostStatus } from './types'

import type { BufferMetric, BufferPostSummary, BufferReadTarget } from '../buffer-read-types'

const API_URL = 'https://api.buffer.com'
const CHANNELS_QUERY = `query Channels($organizationId: OrganizationId!) {
  channels(input: { organizationId: $organizationId }) {
    id organizationId service type serviceId name displayName externalLink isDisconnected isLocked isQueuePaused
  }
}`

type RecordValue = Record<string, unknown>
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value : null

function requester(apiKey: string, fetchImpl: typeof fetch = fetch) {
  return async (query: string, variables: RecordValue = {}, mutation = false): Promise<RecordValue> => {
    let response: Response | undefined
    const attempts = mutation ? 1 : 2
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        response = await fetchImpl(API_URL, {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, variables }), redirect: 'error', signal: AbortSignal.timeout(mutation ? 45000 : 15000),
        })
      } catch {
        if (attempt + 1 < attempts) { await new Promise((resolve) => setTimeout(resolve, 300)); continue }
        const error = new AutomateToolError('Buffer tidak dapat dihubungi', true, 'buffer') as AutomateToolError & { uncertain?: boolean }
        if (mutation) error.uncertain = true
        throw error
      }
      if (!mutation && attempt + 1 < attempts && (response.status >= 500 || response.status === 429)) {
        const retry = response.headers.get('Retry-After')
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : retry ? Math.max(0, (Date.parse(retry) - Date.now()) / 1000) : 0.3
        // Long provider cooldowns are surfaced, not ignored or slept indefinitely.
        if (Number.isFinite(seconds) && seconds <= 2) {
          await response.body?.cancel()
          await new Promise((resolve) => setTimeout(resolve, Math.max(300, seconds * 1000)))
          continue
        }
      }
      break
    }
    if (!response) throw new AutomateToolError('Buffer tidak dapat dihubungi', true, 'buffer')
    if (!response.ok) {
      const error = new AutomateToolError(response.status === 401 || response.status === 403 ? 'API key atau akses Buffer ditolak' : response.status === 429 ? 'Batas request Buffer tercapai — tunggu sebelum mencoba lagi' : 'Buffer menolak permintaan', response.status >= 500 || response.status === 429, 'buffer') as AutomateToolError & { uncertain?: boolean }
      if (mutation && response.status >= 500) error.uncertain = true
      throw error
    }
    const payload = record(await response.json().catch(() => null))
    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      const error = new AutomateToolError('Buffer menolak operasi GraphQL — periksa izin dan input', false, 'buffer') as AutomateToolError & { uncertain?: boolean }
      if (mutation) error.uncertain = true
      throw error
    }
    if (!payload.data || typeof payload.data !== 'object') {
      const error = new AutomateToolError('Respons Buffer tidak lengkap', true, 'buffer') as AutomateToolError & { uncertain?: boolean }
      if (mutation) error.uncertain = true
      throw error
    }
    return record(payload.data)
  }
}

export async function inspectBufferAccount(apiKey: string, options: { fetchImpl?: typeof fetch } = {}) {
  const data = await requester(apiKey, options.fetchImpl)(`query Connection { account { id organizations { id name } } }`)
  const account = record(data.account)
  if (!text(account.id) || !Array.isArray(account.organizations)) throw new AutomateToolError('Respons akun Buffer tidak lengkap', false, 'buffer')
  return {
    id: String(account.id),
    organizations: account.organizations.flatMap((value) => {
      const organization = record(value)
      return text(organization.id) && text(organization.name) ? [{ id: String(organization.id), name: String(organization.name) }] : []
    }),
  }
}

function channelAccount(value: unknown, organizationId: string): AutomateToolAccount | null {
  const row = record(value)
  if (row.organizationId !== organizationId || !text(row.id) || !text(row.serviceId)) return null
  if (row.service !== 'threads' && !(row.service === 'facebook' && row.type === 'page')) return null
  let profile: string | null = null
  let externalLink: string | null = null
  try {
    const link = new URL(String(row.externalLink))
    if (link.protocol === 'https:' && !link.username && !link.password) {
      const allowed = row.service === 'threads' ? ['threads.net', 'threads.com'] : ['facebook.com']
      const host = link.hostname.replace(/^www\./, '')
      if (allowed.includes(host)) {
        externalLink = link.href
        if (row.service === 'threads') profile = /^\/@([^/]+)\/?$/.exec(link.pathname)?.[1] ?? null
      }
    }
  } catch { /* No reliable social URL means no inferred username. */ }
  return {
    id: String(row.id), platform: String(row.service), name: text(row.displayName) ?? text(row.name) ?? String(row.id), profile,
    nativeAccountId: String(row.serviceId), organizationId, externalLink,
    disconnected: row.isDisconnected === true, locked: row.isLocked === true,
  }
}

export async function readBufferPosts(target: BufferReadTarget, options: { cursor?: string; sentOnly?: boolean; fetchImpl?: typeof fetch } = {}) {
  const request = requester(target.apiKey, options.fetchImpl)
  const data = await request(`query History($input: PostsInput!, $after: String) {
    posts(input: $input, first: 20, after: $after) {
      edges { node { id text status createdAt sentAt channelId channel { organizationId } externalLink assets { source type mimeType } } }
      pageInfo { endCursor hasNextPage }
    }
  }`, { input: { organizationId: target.organizationId, filter: { channelIds: [target.channelId], ...(options.sentOnly ? { status: ['sent'] } : {}) }, sort: [{ field: 'createdAt', direction: 'desc' }] }, after: options.cursor ?? null })
  const connection = record(data.posts)
  if (!Array.isArray(connection.edges)) throw new AutomateToolError('Riwayat Buffer tidak lengkap', false, 'buffer')
  const posts: BufferPostSummary[] = connection.edges.flatMap((edge) => {
    const post = record(record(edge).node)
    const organizationId = text(record(post.channel).organizationId)
    if (post.channelId !== target.channelId || organizationId !== target.organizationId || !text(post.id) || !text(post.createdAt)) return []
    return [{
      id: String(post.id), channelId: target.channelId, organizationId, text: typeof post.text === 'string' ? post.text : '', status: String(post.status),
      createdAt: String(post.createdAt), sentAt: text(post.sentAt), externalLink: text(post.externalLink),
      assets: Array.isArray(post.assets) ? post.assets.flatMap((value) => { const asset = record(value); return text(asset.source) ? [{ source: String(asset.source), type: String(asset.type), mimeType: String(asset.mimeType) }] : [] }) : [],
    }]
  })
  const page = record(connection.pageInfo)
  return { posts, nextCursor: page.hasNextPage === true ? text(page.endCursor) : null }
}

export async function readBufferMetrics(target: BufferReadTarget, postId: string, fetchImpl?: typeof fetch) {
  const data = await requester(target.apiKey, fetchImpl)(`query Insights($id: PostId!) {
    post(input: { id: $id }) { id channelId channel { organizationId } metrics { type name value unit } metricsUpdatedAt }
  }`, { id: postId })
  const post = record(data.post)
  if (post.id !== postId || post.channelId !== target.channelId || record(post.channel).organizationId !== target.organizationId) throw new AutomateToolError('Postingan tidak cocok dengan tujuan akun Buffer', false, 'buffer')
  const metrics: BufferMetric[] = Array.isArray(post.metrics) ? post.metrics.flatMap((value) => {
    const metric = record(value)
    return typeof metric.value === 'number' && Number.isFinite(metric.value) && text(metric.type) && text(metric.unit) ? [{ type: String(metric.type), name: text(metric.name) ?? String(metric.type), value: metric.value, unit: String(metric.unit) }] : []
  }) : []
  return { postId, availability: metrics.length > 0 ? 'available' : 'unavailable', metrics, metricsUpdatedAt: text(post.metricsUpdatedAt) }
}

export function createBufferClient(config: { apiKey: string; organizationId: string; fetchImpl?: typeof fetch }): AutomateToolClient {
  const request = requester(config.apiKey, config.fetchImpl)
  let channels: AutomateToolAccount[] | undefined
  const listAccounts = async () => {
    const data = await request(CHANNELS_QUERY, { organizationId: config.organizationId })
    if (!Array.isArray(data.channels)) throw new AutomateToolError('Respons channel Buffer tidak lengkap', false, 'buffer')
    channels = data.channels.map((row) => channelAccount(row, config.organizationId)).filter((row): row is AutomateToolAccount => row !== null)
    return channels
  }
  return {
    listAccounts,
    async submitPost(input) {
      const accounts = channels ?? await listAccounts()
      const channel = accounts.find((account) => account.id === input.accountId)
      if (!channel || channel.disconnected || channel.locked) throw new AutomateToolError('Channel Buffer tidak tersedia untuk publikasi otomatis', false, 'buffer')
      const assets = (input.mediaUrls ?? []).map((url) => {
        const parsed = new URL(url)
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search) throw new AutomateToolError('Media Buffer harus memakai URL HTTPS publik yang stabil', false, 'buffer')
        const video = /\.(mp4|mov|webm)$/i.test(parsed.pathname)
        return video ? { video: { url } } : { image: { url } }
      })
      if (assets.some((asset) => 'video' in asset) && (assets.some((asset) => 'image' in asset) || assets.length > 1)) throw new AutomateToolError('Kombinasi media ini belum didukung otomatis — catat secara manual', false, 'buffer')
      const variables = { input: {
        channelId: input.accountId, text: input.content, schedulingType: 'automatic', mode: 'customScheduled', dueAt: input.scheduledAt, assets,
        ...(channel.platform === 'facebook' ? { metadata: { facebook: { type: 'post' } } } : {}),
        ...(channel.platform === 'threads' && input.reply ? { metadata: { threads: { thread: [{ text: input.content, assets }, { text: input.reply, assets: [] }] } } } : {}),
      } }
      const data = await request(`mutation Publish($input: CreatePostInput!) { createPost(input: $input) {
        __typename ... on PostActionSuccess { post { id channelId status externalLink } } ... on MutationError { message }
      } }`, variables, true)
      const outcome = record(data.createPost)
      if (outcome.__typename !== 'PostActionSuccess') {
        const error = new AutomateToolError('Buffer menolak publikasi — periksa channel, format media, dan batas paket', false, 'buffer') as AutomateToolError & { uncertain?: boolean }
        if (!['NotFoundError', 'UnauthorizedError', 'LimitReachedError', 'InvalidInputError'].includes(String(outcome.__typename))) error.uncertain = true
        throw error
      }
      const post = record(outcome.post)
      if (!text(post.id) || post.channelId !== input.accountId) {
        const error = new AutomateToolError('Buffer menerima request tetapi identitas hasil belum dapat dipastikan', false, 'buffer') as AutomateToolError & { uncertain: boolean }
        error.uncertain = true
        throw error
      }
      return { postId: String(post.id), accountId: input.accountId }
    },
    async fetchPostState(postId, expectedAccountId) {
      const data = await request(`query State($id: PostId!) { post(input: { id: $id }) { id channelId channelService status externalLink sentAt error { message } metadata { ... on ThreadsPostMetadata { threadCount thread { text } } } } }`, { id: postId })
      const post = record(data.post)
      if (!text(post.id)) return null
      if (expectedAccountId && post.channelId !== expectedAccountId) throw new AutomateToolError('Channel hasil Buffer berbeda dari tujuan publikasi', false, 'buffer')
      if (post.id !== postId) throw new AutomateToolError('Identitas postingan Buffer tidak cocok dengan request', false, 'buffer')
      const accounts = channels ?? await listAccounts()
      if (!accounts.some((account) => account.id === post.channelId && account.platform === post.channelService)) throw new AutomateToolError('Postingan Buffer tidak berada dalam organisasi/channel yang dipilih', false, 'buffer')
      const status: AutomateToolPostStatus = post.status === 'sent' ? 'published' : post.status === 'error' ? 'failed' : post.status === 'scheduled' || post.status === 'sending' ? 'queued' : 'unknown'
      const metadata = record(post.metadata)
      const threadTexts = Array.isArray(metadata.thread) && metadata.threadCount === metadata.thread.length
        ? metadata.thread.map((item) => typeof record(item).text === 'string' ? String(record(item).text) : '') : undefined
      return { id: String(post.id), status, releaseId: null, releaseUrl: text(post.externalLink), publishedAt: text(post.sentAt), ...(threadTexts ? { threadTexts } : {}) }
    },
  }
}
