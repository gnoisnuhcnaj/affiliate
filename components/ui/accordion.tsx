"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Accordion as AccordionPrimitive } from "radix-ui"
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { motion } from "motion/react"
import { EASE_OUT } from "@/components/motion-provider"

function Accordion({
  className,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Root>) {
  return (
    <AccordionPrimitive.Root
      data-slot="accordion"
      className={cn("flex w-full flex-col", className)}
      {...props}
    />
  )
}

function AccordionItem({
  className,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn("not-last:border-b", className)}
      {...props}
    />
  )
}

function AccordionTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Trigger>) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "group/accordion-trigger relative flex flex-1 items-start justify-between rounded-lg border border-transparent py-2.5 text-left text-sm font-medium transition-all outline-none hover:underline focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:after:border-ring disabled:pointer-events-none disabled:opacity-50 **:data-[slot=accordion-trigger-icon]:ml-auto **:data-[slot=accordion-trigger-icon]:size-4 **:data-[slot=accordion-trigger-icon]:text-muted-foreground",
          className
        )}
        {...props}
      >
        {children}
        <ChevronDownIcon data-slot="accordion-trigger-icon" className="pointer-events-none shrink-0 group-aria-expanded/accordion-trigger:hidden" />
        <ChevronUpIcon data-slot="accordion-trigger-icon" className="pointer-events-none hidden shrink-0 group-aria-expanded/accordion-trigger:inline" />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}

function AccordionContent({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof AccordionPrimitive.Content>) {
  const contentRef = React.useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = React.useState(false)

  // Radix publishes no hook for an item's open state — `useAccordionItem` and
  // `useCollapsibleContext` are internal and `radix-ui` re-exports neither. It
  // does stamp `data-state="open"|"closed"` on the content, and it re-renders
  // this component on every state change, so reading that attribute in a layout
  // effect after the commit is enough.
  //
  // No dependency array ON PURPOSE, and that is what the eslint-disable below
  // is about: the effect has to run after EVERY commit, because the only signal
  // is an attribute another component writes. With `[]` it would read
  // `data-state` once on mount and never again, and every open after the first
  // would animate to 0 — a silent, total breakage. `setOpen` bails out when the
  // value is unchanged, so this settles after one extra render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useLayoutEffect(() => {
    const el = contentRef.current
    if (!el) return
    setOpen(el.dataset.state === "open")
  })

  const setRefs = React.useCallback(
    (node: HTMLDivElement | null) => {
      contentRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )

  return (
    <AccordionPrimitive.Content asChild {...props} ref={setRefs}>
      <motion.div
        data-slot="accordion-content"
        // DIVERGES FROM UPSTREAM SHADCN — a future `pnpm dlx shadcn add
        // accordion` overwrites this file. Re-apply this change if it does.
        //
        // Upstream animates height with `animate-accordion-down`/`-up`, which
        // are @keyframes, and keyframes RESTART FROM ZERO when interrupted.
        // This is the app's most rapidly toggled control (collapsible, four
        // rows, worked over and over), so a second click mid-expand snapped
        // the content back to 0px and restarted the animation.
        //
        // Motion owns the height instead, because a plain CSS transition
        // cannot do the job at all here: Radix UNMOUNTS collapsed content, so
        // opening mounts a brand-new element. A transition only runs between
        // two computed styles of the SAME element, so a first style of
        // `height: var(--radix-accordion-content-height)` would snap open with
        // no animation. Keyframes worked because `from { height: 0 }` supplied
        // the missing starting point; `initial` supplies it here. Motion also
        // retargets from the CURRENT height when the target flips mid-flight,
        // which is the actual fix.
        //
        // The `animation-name` below is Radix plumbing, not decoration:
        // `usePresence` decides when to unmount collapsing content from
        // `animationstart`/`animationend` — there is no `transitionend`
        // listener and it reads `animationName` alone. With no animation,
        // Radix sees `animationName: "none"`, takes the instant UNMOUNT
        // branch, and the content pops away instead of collapsing. So Motion
        // animates the height while an animation named per state still runs.
        // Those keyframes (`accordion-presence-down`/`-up`, app/globals.css)
        // animate a registered custom property, so they are visually inert and
        // cannot fight Motion over `height`.
        //
        // The names are deliberately NOT `accordion-down`/`-up`: tw-animate-css
        // and shadcn/tailwind.css both define those, and Tailwind emits their
        // definitions AFTER this file, so an override here loses the cascade.
        //
        // The animation runs 240ms while Motion runs 200ms, and the gap is
        // load-bearing. Both start on the same commit, and if the animation
        // ended first Radix would UNMOUNT while the tail of the collapse is
        // still on screen — the exact pop this comment exists to prevent. The
        // extra 40ms cannot be seen: the height is already 0 by then.
        className="overflow-hidden text-sm data-open:[animation-name:accordion-presence-down] data-closed:[animation-name:accordion-presence-up] [animation-duration:240ms]"
        initial={false}
        animate={{ height: open ? "auto" : 0 }}
        transition={{ duration: 0.2, ease: EASE_OUT }}
      >
        <div
          // `h-auto`, not `h-(--radix-accordion-content-height)`: with Motion on
          // the content element, Radix's own height measurement now samples it
          // MID-ANIMATION, so that variable holds the current animated height
          // rather than the settled one. Sizing the inner box from it would
          // squash the content on a re-open. Natural height is both correct and
          // self-updating when rows stream in after opening.
          className={cn(
            "h-auto pt-0 pb-2.5 [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
            className
          )}
        >
          {children}
        </div>
      </motion.div>
    </AccordionPrimitive.Content>
  )
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
