import type { MobileMcpReadOnly } from './mobile-mcp'
import { TemporaryHeartbeatError, type createWorkspaceInventoryClient } from './workspace-inventory'

type WorkspaceInventoryReporterOptions =
  | {
      allDevices?: false
      selectedSerial: string
      token: string
      mcp: Pick<MobileMcpReadOnly, 'listDevices'>
      client: Pick<ReturnType<typeof createWorkspaceInventoryClient>, 'heartbeat'>
    }
  | {
      allDevices: true
      selectedSerial?: string
      token: string
      mcp: Pick<MobileMcpReadOnly, 'listDevices'>
      client: Pick<ReturnType<typeof createWorkspaceInventoryClient>, 'heartbeatDevices'>
    }

/** Inventory only. The existing host timer schedules reports; this module cannot claim jobs,
 * read screens or control devices. A rejected/uncertain report stops the session without retry.
 */
export function createWorkspaceInventoryReporter(options: WorkspaceInventoryReporterOptions) {
  if (!/^wbridge_[A-Za-z0-9_-]{21}_[A-Za-z0-9_-]{43}$/.test(options.token)) throw new Error('Invalid inventory binding')
  if (!options.allDevices && !/^[A-Za-z0-9_.:-]{1,128}$/.test(options.selectedSerial)) throw new Error('Invalid inventory binding')
  const { token, mcp } = options
  const stop = new AbortController()
  let busy = false
  let delay = 10_000
  return {
    stop() { stop.abort() },
    async runOnce(externalSignal?: AbortSignal) {
      if (stop.signal.aborted) throw new Error('Inventory reporter stopped')
      if (busy) throw new Error('Inventory reporter busy')
      busy = true
      const signal = AbortSignal.any([stop.signal, ...(externalSignal ? [externalSignal] : [])])
      try {
        const devices = await mcp.listDevices(async () => signal.throwIfAborted(), signal)
        signal.throwIfAborted()
        let status: string
        if (options.allDevices) {
          await options.client.heartbeatDevices(token, devices, signal)
          status = devices.some(device => device.state === 'online')
            ? 'Terhubung · multi-HP aktif'
            : 'Menunggu HP dicolokkan ke USB'
        } else {
          const selected = devices.filter(device => device.id === options.selectedSerial)
          if (selected.length > 1) throw new Error('Selected inventory ambiguous')
          await options.client.heartbeat(token, options.selectedSerial, selected, signal)
          status = selected[0]?.state === 'online' ? 'Terhubung · hanya status perangkat' : 'Menunggu HP yang dipasangkan'
        }
        signal.throwIfAborted()
        delay = 10_000
        return { delay, status }
      } catch (error) {
        if (!signal.aborted && error instanceof TemporaryHeartbeatError) {
          delay = Math.min(delay * 2, 120_000)
          return { delay, status: 'Menunggu jaringan · akan mencoba lagi' }
        }
        stop.abort(); throw error
      }
      finally { busy = false }
    },
  }
}
