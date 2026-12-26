import type { MobileToolInvoker } from '@/connector/core/mobile-platform-uploader'

export interface FakeElement {
  text?: string
  label?: string
  id?: string
  type?: string
  at?: [x: number, y: number]
  size?: [width: number, height: number]
}

export type FakeScreen = FakeElement[]

/**
 * A phone reduced to named screens. `routes` says which screen an action leads to, keyed by
 * `launch`, `url:<address>`, `type:<text>`, or `tap:<text, label or id>`.
 */
export function createFakePhone(setup: {
  screens: Record<string, FakeScreen>
  routes?: Record<string, string>
  start?: string
  packages?: string[]
}) {
  const calls: { tool: string; args: Record<string, unknown> }[] = []
  const tapped: string[] = []
  const phone = {
    /** What was pressed: the id when there is one, else its text or label. */
    tapped,
    screens: { ...setup.screens },
    current: setup.start ?? 'home',
    calls,
    tools: () => calls.map((call) => call.tool),
  }
  const go = (key: string) => {
    const next = setup.routes?.[key]
    if (next) phone.current = next
  }
  const place = (element: FakeElement, index: number) => ({
    at: element.at ?? ([540, 200 + index * 100] as [number, number]),
    size: element.size ?? ([200, 60] as [number, number]),
  })
  const reply = (text: string) => ({ content: [{ type: 'text' as const, text }] })

  const invoke: MobileToolInvoker = async (_serial, tool, args) => {
    calls.push({ tool, args })
    const elements = phone.screens[phone.current] ?? []
    switch (tool) {
      case 'mobile_list_apps':
        return reply(JSON.stringify(setup.packages ?? ['com.shopee.id']))
      case 'mobile_launch_app':
        go('launch')
        return reply('ok')
      case 'mobile_open_url':
        go(`url:${String(args.url)}`)
        return reply('ok')
      case 'mobile_press_button':
        if (args.button === 'HOME') phone.current = 'home'
        return reply('ok')
      case 'mobile_click_on_screen_at_coordinates': {
        const hit = elements.find((element, index) => {
          const { at } = place(element, index)
          return at[0] === args.x && at[1] === args.y
        })
        tapped.push(hit?.id ?? hit?.text ?? hit?.label ?? 'kosong')
        for (const key of [hit?.text, hit?.label, hit?.id]) if (key) go(`tap:${key}`)
        return reply('ok')
      }
      case 'mobile_type_keys':
        go(`type:${String(args.text)}`)
        return reply('ok')
      case 'mobile_list_elements_on_screen':
        return reply(
          JSON.stringify(
            elements.map((element, index) => {
              const { at, size } = place(element, index)
              return {
                type: element.type ?? 'TextView',
                text: element.text ?? '',
                label: element.label ?? '',
                identifier: element.id ?? '',
                coordinates: { x: at[0] - size[0] / 2, y: at[1] - size[1] / 2, width: size[0], height: size[1] },
              }
            }),
          ),
        )
      default:
        return reply('ok')
    }
  }
  return Object.assign(phone, { invoke })
}
