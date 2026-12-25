/**
 * iOS-Settings look for a form panel (2026-12-25, user reference): grouped
 * rounded cards, name on the left, value on the right. Classes only: the
 * markup stays shadcn Field / Select / Switch, so behaviour is untouched.
 */
export const SETTINGS_SURFACE = 'bg-muted dark:bg-background'

export const SETTINGS_CARD =
  'gap-0! overflow-hidden rounded-[1.625rem] border bg-card dark:bg-muted/70'

/** One row; the hairline starts at the text, not at the card edge. */
export const SETTINGS_ROW =
  'relative min-h-13 flex-row items-center! gap-3 px-5 text-base sm:text-[15px] not-last:after:pointer-events-none not-last:after:absolute not-last:after:right-0 not-last:after:bottom-0 not-last:after:left-5 not-last:after:h-px not-last:after:bg-border has-[:focus-visible]:bg-accent/60'

export const SETTINGS_LABEL = 'flex-none! text-base font-normal whitespace-nowrap sm:text-[15px]'

export const SETTINGS_VALUE = 'ml-auto min-w-0 truncate text-right text-base text-muted-foreground sm:text-[15px]'

export const SETTINGS_HEADING = 'px-5 text-base font-medium text-muted-foreground sm:text-[15px]'

export const SETTINGS_HINT = 'px-5 text-[13px] leading-snug text-muted-foreground'

/** Select trigger that fills the row; pass a ChevronsUpDown child, the stock chevron is hidden. */
export const SETTINGS_TRIGGER =
  'h-13! w-auto min-w-0 flex-1 justify-end gap-1.5 rounded-none border-0! bg-transparent! p-0 text-base text-muted-foreground ring-0! sm:text-[15px] [&>svg:last-child]:hidden'

/** Rounded translucent menu with the tick on the left. */
export const SETTINGS_MENU =
  'min-w-56 rounded-3xl bg-popover/85 p-1.5 backdrop-blur-xl [&_[data-slot=select-item]]:rounded-2xl [&_[data-slot=select-item]]:py-2.5 [&_[data-slot=select-item]]:pr-4 [&_[data-slot=select-item]]:pl-10 [&_[data-slot=select-item]]:text-[15px] [&_[data-slot=select-item]>span:first-child]:right-auto [&_[data-slot=select-item]>span:first-child]:left-3.5'

/** Same menu for a DropdownMenu of radio items. */
export const SETTINGS_DROPDOWN =
  'w-auto min-w-56 rounded-3xl bg-popover/85 p-1.5 backdrop-blur-xl [&_[role=menuitemradio]]:rounded-2xl [&_[role=menuitemradio]]:py-2.5 [&_[role=menuitemradio]]:pr-4 [&_[role=menuitemradio]]:pl-10 [&_[role=menuitemradio]]:text-[15px] [&_[role=menuitemradio]>span:first-child]:right-auto [&_[role=menuitemradio]>span:first-child]:left-3.5'

export const SETTINGS_TEXTAREA =
  'min-h-13 resize-none rounded-none border-0 bg-transparent px-5 py-3.5 text-base shadow-none focus-visible:ring-0 sm:text-[15px] dark:bg-transparent'

/** Glass control that floats over scrolling content. */
const GLASS =
  'rounded-full border border-foreground/10 bg-card/60! text-foreground shadow-sm backdrop-blur-xl backdrop-saturate-150 dark:bg-white/10!'

export const SETTINGS_ROUND_BUTTON = `${GLASS} size-11 hover:bg-card/80! dark:hover:bg-white/15! [&_svg]:size-5!`

export const SETTINGS_PILL = `${GLASS} flex h-11 shrink-0 items-center gap-2 px-3.5 text-sm font-medium`

/**
 * Transparent bar over the scroller. The blur sits in its own masked layer so
 * it fades out instead of ending in a hard edge.
 */
export const SETTINGS_TOP_BAR =
  'z-20 flex items-center gap-3 px-4 py-3 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-[calc(100%+1.25rem)] before:bg-linear-to-b before:from-muted/80 before:to-transparent before:backdrop-blur-md before:[mask-image:linear-gradient(to_bottom,black_45%,transparent)] dark:before:from-background/80'

/** Same idea upside down; only the button inside catches clicks. */
export const SETTINGS_BOTTOM_BAR =
  'pointer-events-none sticky bottom-0 z-20 mx-0 mt-auto mb-0 flex-col rounded-none border-0 bg-transparent p-4 pt-6 sm:flex-col *:pointer-events-auto before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-linear-to-t before:from-muted/70 before:to-transparent dark:before:from-background/70'
