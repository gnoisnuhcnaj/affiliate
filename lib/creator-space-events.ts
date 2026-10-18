import 'server-only'
import { Client } from 'pg'
import { listenLocalDatabase } from '@/db'

export interface CreatorSpaceChange { submissionId: string; ownerId: string }
type Event = CreatorSpaceChange | null
const CHANNEL = 'creator_space_changes'
export function parseCreatorSpaceChange(payload: string): CreatorSpaceChange | null {
  try {
    const value: unknown = JSON.parse(payload)
    if (!value || typeof value !== 'object' || !('submissionId' in value) || !('ownerId' in value)) return null
    if (typeof value.submissionId !== 'string' || typeof value.ownerId !== 'string' || value.submissionId.length > 200 || value.ownerId.length > 200) return null
    return { submissionId: value.submissionId, ownerId: value.ownerId }
  } catch { return null }
}

function createHub() {
  const subscribers = new Set<(event: Event) => void>()
  let client: Client | null = null
  let unlisten: (() => Promise<void>) | null = null
  let connecting: Promise<void> | null = null
  let retry: ReturnType<typeof setTimeout> | null = null
  let attempts = 0
  let ready = false
  const emit = (event: Event) => { for (const callback of subscribers) callback(event) }
  const receive = (payload: string) => { const event = parseCreatorSpaceChange(payload); if (event) emit(event) }
  const schedule = () => {
    ready = false
    if (!subscribers.size || retry) return
    const delay = Math.min(30_000, 500 * 2 ** Math.min(attempts++, 6)) + Math.random() * 500
    retry = setTimeout(() => { retry = null; void connect().catch(schedule) }, delay)
  }
  const connect = (): Promise<void> => {
    if (ready) return Promise.resolve()
    if (connecting) return connecting
    connecting = (async () => {
      const url = process.env.REALTIME_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim()
      if (url) {
        const connection = new Client({ connectionString: url, connectionTimeoutMillis: 5000, application_name: 'creator-space-listener' })
        client = connection
        const failed = () => {
          if (client !== connection) return
          client = null; ready = false
          void connection.end().catch(() => {})
          schedule()
        }
        connection.on('error', failed)
        connection.on('end', failed)
        connection.on('notification', (event) => { if (event.channel === CHANNEL && event.payload) receive(event.payload) })
        try { await connection.connect(); await connection.query(`LISTEN ${CHANNEL}`) }
        catch (error) { if (client === connection) client = null; await connection.end().catch(() => {}); throw error }
      } else {
        if (process.env.NODE_ENV === 'production') throw new Error('Production listener requires PostgreSQL')
        unlisten = await listenLocalDatabase(CHANNEL, receive)
      }
      ready = true; attempts = 0
      emit(null) // Listener reconnect: snapshots, not NOTIFY, recover missed changes.
    })().finally(() => { connecting = null })
    return connecting
  }
  return {
    isReady: () => ready,
    async subscribe(callback: (event: Event) => void) {
      if (subscribers.size >= 100) throw new Error('Realtime subscriber limit reached')
      subscribers.add(callback)
      try { await connect() } catch (error) { subscribers.delete(callback); schedule(); throw error }
      return () => {
        subscribers.delete(callback)
        if (subscribers.size) return
        if (retry) clearTimeout(retry)
        retry = null; ready = false
        const previous = client; client = null
        if (previous) void previous.end().catch(() => {})
        const stop = unlisten; unlisten = null
        if (stop) void stop().catch(() => {})
      }
    },
  }
}
const globalHub = globalThis as unknown as { creatorSpaceHub?: ReturnType<typeof createHub> }
export function creatorSpaceListenerReady() { return globalHub.creatorSpaceHub?.isReady() ?? false }
export function subscribeCreatorSpace(callback: (event: Event) => void) {
  globalHub.creatorSpaceHub ??= createHub()
  return globalHub.creatorSpaceHub.subscribe(callback)
}
