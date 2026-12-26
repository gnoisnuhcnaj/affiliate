import { NEW_PHONE_NAME } from '../protocol/usb-phones'
import type { InventoryDevice } from './workspace-inventory'

const ADB_STATES: Record<string, InventoryDevice['state']> = {
  device: 'online',
  unauthorized: 'unauthorized',
  offline: 'offline',
}

/** Every physical phone `adb devices -l` lists, also those still waiting for "Allow". */
export function parseUsbPhones(output: string): InventoryDevice[] {
  const phones = new Map<string, InventoryDevice>()
  for (const line of output.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_.:-]{1,128})\s+(device|unauthorized|offline)(?:\s|$)(.*)$/.exec(line.trim())
    if (!match || match[1].startsWith('emulator-') || match[1].startsWith('-') || phones.has(match[1])) continue
    const model = /\bmodel:(\S+)/.exec(match[3])?.[1].replaceAll('_', ' ')
    phones.set(match[1], { id: match[1], name: model ?? NEW_PHONE_NAME, state: ADB_STATES[match[2]] })
    if (phones.size >= 32) break
  }
  return [...phones.values()]
}

/** Adds phones that still wait for permission; the phone tool itself only lists usable ones. */
export async function addWaitingPhones(
  ready: readonly InventoryDevice[],
  readUsb: () => Promise<InventoryDevice[]>,
): Promise<InventoryDevice[]> {
  const known = new Set(ready.map((phone) => phone.id))
  const usb = await readUsb().catch(() => [])
  return [...ready, ...usb.filter((phone) => phone.state === 'unauthorized' && !known.has(phone.id))]
}
