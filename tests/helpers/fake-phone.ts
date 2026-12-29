import type { MobileToolInvoker } from '@/connector/core/mobile-platform-uploader'

export interface FakeElement {
  text?: string
  label?: string
  id?: string
  type?: string
  at?: [x: number, y: number]
  size?: [width: number, height: number]
  checked?: boolean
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
                ...(element.checked ? { checked: true } : {}),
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

/**
 * Answers the account check that runs before every upload (ADR-0101) for a phone script that only
 * describes the upload itself: the first app start leads to a Profile tab that shows `username`.
 */
export function withOwnProfile(invoke: MobileToolInvoker, username = 'sliceoflivou'): MobileToolInvoker {
  let starts = 0
  let onProfile = false
  const reply = (text: string) => ({ content: [{ type: 'text' as const, text }] })
  return async (serial, tool, args, signal) => {
    if (tool === 'mobile_terminate_app') starts += 1
    if (starts !== 1) return invoke(serial, tool, args, signal)
    if (tool === 'mobile_click_on_screen_at_coordinates') onProfile = true
    if (tool !== 'mobile_list_elements_on_screen') return reply('ok')
    const tab = { type: 'TextView', label: 'Profil', coordinates: { x: 900, y: 2100, width: 100, height: 60 } }
    // The three places TikTok, Instagram and Shopee write the username of the open profile.
    const names = [
      { text: `@${username}`, identifier: 'com.ss.android.ugc.trill:id/taw' },
      { text: username, identifier: 'com.instagram.android:id/action_bar_title' },
      { text: '', identifier: 'com.instagram.android:id/profile_header_container' },
      { text: username, identifier: 'labelUserName' },
    ].map((name) => ({ type: 'TextView', ...name, coordinates: { x: 200, y: 120, width: 200, height: 40 } }))
    return reply(JSON.stringify(onProfile ? [...names, tab] : [tab]))
  }
}
