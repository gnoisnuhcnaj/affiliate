import {
  getBrokenDeviceSlotIssue,
  isMobileMcpPlatform,
  lookupDeviceSlot,
  type AccountDeviceSlotSummary,
  photoPhoneKey,
} from './device-slot-types'

/** Account page order: Facebook and Threads hang under Instagram, their cross-post source. */
export const REGISTER_PLATFORM_ORDER = ['tiktok', 'shopee', 'instagram', 'facebook', 'threads'] as const

export type RegisterPlatform = (typeof REGISTER_PLATFORM_ORDER)[number]
export type CrossPostChild = 'facebook' | 'threads'

/**
 * Where the affiliate link of one platform's post ends up.
 *
 * `cart_manual`: the phone attaches carts on Shopee and TikTok only, so an
 * Instagram/Facebook cart is still added by a person. `link_manual`: the post
 * is made by Instagram's own cross-post, which the phone cannot comment on yet.
 */
export type LinkRoute = 'cart' | 'cart_later' | 'cart_manual' | 'second_caption' | 'comment' | 'link_manual' | 'none'

/** Why a platform cannot be scheduled right now. */
export type PlatformBlocker = 'no_account' | 'carousel' | 'no_device' | 'device_issue' | 'not_connected' | 'cart_missing'

export interface RegisterAccount {
  id: string
  platform: string
  username: string
  tiktokCartStatus?: string
  /** Threads only goes out through a healthy Buffer connection. */
  bufferReady?: boolean
}

export interface CrossPostSetting {
  instagramToFacebook: boolean
  instagramToThreads: boolean
}

export interface RegisterPlatformPlan {
  platform: RegisterPlatform
  blocker: PlatformBlocker | null
  /** Posted by Instagram's cross-post, so it follows Instagram and gets no upload of its own. */
  linked: boolean
  selected: boolean
  route: LinkRoute
}

export const isRegisterPlatform = (value: unknown): value is RegisterPlatform =>
  (REGISTER_PLATFORM_ORDER as readonly unknown[]).includes(value)

export const isCrossPostChild = (platform: RegisterPlatform): platform is CrossPostChild =>
  platform === 'facebook' || platform === 'threads'

/** The cross-post switch lives in the Instagram app per account, never per post. */
export const crossPostsTo = (setting: CrossPostSetting | null | undefined, platform: string): boolean =>
  (platform === 'facebook' && setting?.instagramToFacebook === true) ||
  (platform === 'threads' && setting?.instagramToThreads === true)

function linkRoute(platform: RegisterPlatform, cartReady: boolean): LinkRoute {
  if (platform === 'threads') return 'second_caption'
  if (platform === 'shopee') return 'cart'
  // TikTok always goes out organic first, even when its cart is ready.
  if (platform === 'tiktok') return cartReady ? 'cart_later' : 'none'
  if (cartReady) return 'cart_manual'
  return platform === 'facebook' ? 'comment' : 'none'
}

/**
 * Decide, for one Akun, where the Content goes and how each post carries its
 * link, so the operator never has to remember which handle has a cart or phone.
 */
export function planRegisterPlatforms({
  accounts,
  deviceSlots,
  crossPost,
  excluded,
  carousel,
  photoPhones = new Set(),
}: {
  accounts: readonly RegisterAccount[]
  deviceSlots: Record<string, AccountDeviceSlotSummary>
  crossPost: CrossPostSetting | undefined
  excluded: ReadonlySet<RegisterPlatform>
  carousel: boolean
  /** Phones that learned to upload several photos, as `photoPhoneKey`. */
  photoPhones?: ReadonlySet<string>
}): RegisterPlatformPlan[] {
  const find = (platform: RegisterPlatform) =>
    accounts.find((entry) => entry.platform.trim().toLowerCase() === platform)

  const blockerFor = (platform: RegisterPlatform): PlatformBlocker | null => {
    const account = find(platform)
    if (!account) return 'no_account'
    if (!isMobileMcpPlatform(platform)) {
      // Whoever posts the carousel to Instagram by hand triggers this one too.
      if (carousel && crossPostsTo(crossPost, platform) && find('instagram')) return 'carousel'
      return account.bufferReady ? null : 'not_connected'
    }
    const slot = lookupDeviceSlot(deviceSlots, account)
    if (carousel && !(slot && photoPhones.has(photoPhoneKey(slot.deviceId, platform)))) return 'carousel'
    if (platform === 'shopee' && account.tiktokCartStatus !== 'ready') return 'cart_missing'
    if (!slot) return 'no_device'
    return getBrokenDeviceSlotIssue(slot, platform) ? 'device_issue' : null
  }

  const instagramSelected = blockerFor('instagram') === null && !excluded.has('instagram')
  return REGISTER_PLATFORM_ORDER.map((platform) => {
    const account = find(platform)
    const linked = !!account && instagramSelected && crossPostsTo(crossPost, platform)
    const blocker = linked ? null : blockerFor(platform)
    return {
      platform,
      blocker,
      linked,
      selected: linked || (blocker === null && !excluded.has(platform)),
      route: linked ? 'link_manual' : linkRoute(platform, account?.tiktokCartStatus === 'ready'),
    }
  })
}

/** Facebook takes the link in a comment, Threads in its second post. */
export const needsSecondCaption = (plan: Pick<RegisterPlatformPlan, 'platform' | 'selected'>): boolean =>
  plan.selected && isCrossPostChild(plan.platform)
