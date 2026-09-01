"use client"

import * as React from "react"
import { DropdownMenu as DropdownMenuPrimitive, Slot as SlotPrimitive } from "radix-ui"
import { CheckIcon, ChevronRightIcon } from "lucide-react"

import {
  popoverClampClass,
  popoverMotionClass,
  popoverSurfaceClass,
} from "@/components/shared/overlay"
import { CONTROL_PANEL } from "@/components/ui/control"
import { cn } from "@/lib/utils"

/**
 * THE MENU SYSTEM (§ overlays, navigation, actions).
 *
 * Row actions, a toolbar's overflow, sort and density, the language switcher, the
 * quick-add list: all the same object, and until now each one was hand-assembled
 * from Radix parts with its own class strings. This is that object, once.
 *
 * KEYBOARD is Radix's, not a hand-rolled listbox's: Up/Down, Home/End, type-ahead
 * (start typing a row's label and it moves there — the single most useful thing in
 * a menu for someone who lives on the keyboard), Escape to close, focus returned
 * to the trigger, and the arrow keys mapped through the DirectionProvider so they
 * run the right way in Arabic. Nothing here re-implements any of it, and nothing
 * here can get it subtly wrong.
 *
 * THE SURFACE is the shared popover surface (glass, place 3 of 3 — 95% of the
 * popover token over a blur), so a menu, the select panel and a filter popover are
 * the same plane. The HIGHLIGHT is the client's brand wash with its measured ink:
 * a menu is a selection surface, and selection is where the office's own colour
 * belongs. Mouse hover and keyboard highlight are ONE state, which is what makes
 * arrowing through a menu feel like hovering it.
 *
 * At rest the menu is near-monochrome; the only coloured row is a destructive one,
 * and that row carries an icon and a verb as well, never the hue alone.
 */

/* Non-modal BY DEFAULT (founder: "sometimes i click the page i wanna go and it
   doesnt take me there — i have to click again"): Radix's modal menus put a
   dismissable layer over the whole page, so the first click anywhere else is
   spent closing the menu and never reaches the link under it. Non-modal keeps
   outside targets live — one click closes the menu AND lands where it was
   aimed. Escape/arrows/focus-return behave the same either way. `modal` can
   still be passed per-menu when a flow truly must trap the page. */
const DropdownMenu = (
  props: React.ComponentProps<typeof DropdownMenuPrimitive.Root>
) => <DropdownMenuPrimitive.Root modal={false} {...props} />
const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger
const DropdownMenuGroup = DropdownMenuPrimitive.Group
const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup
const DropdownMenuPortal = DropdownMenuPrimitive.Portal
const DropdownMenuSub = DropdownMenuPrimitive.Sub

const DropdownMenuContent = ({
  className,
  sideOffset = 6,
  align = "start",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content>) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.Content
      data-slot="dropdown-content"
      sideOffset={sideOffset}
      align={align}
      className={cn(
        /* CONTROL_PANEL is the baseline dress every pill trigger's panel
           shares (control.ts): the radius, the hairline, the shadow, the
           fade+zoom entrance. The shared popover surface then lays the glass
           tint over it and deliberately keeps the last word on the surface,
           so a menu, the select panel and the notification panel stay one
           plane even if the two modules ever disagree. */
        CONTROL_PANEL,
        popoverSurfaceClass,
        popoverClampClass,
        "min-w-52",
        /* ONE motion string, both directions (overlay.tsx): the open pair and
           the CLOSE pair — fade-out AND zoom-out-95 — so the menu leaves the
           way it arrived instead of being cut. It lands after CONTROL_PANEL,
           whose own closed half was missing the zoom. */
        popoverMotionClass,
        className
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
)

/**
 * One row's geometry and type, shared by every kind of item below so a plain row,
 * a checkable row and a radio row are the same height and the same rhythm.
 *
 * `ps-2 pe-8`: the tick's lane is reserved on the logical END for the checkable
 * kinds, so a label never shifts when the choice moves. 15px type, the body floor,
 * and a 44px floor on a coarse pointer.
 */
const itemClass =
  "relative flex cursor-pointer items-center gap-2 rounded-md py-2 ps-2 pe-8 text-sm outline-none select-none pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0"

/** Radix stamps `data-highlighted` on the active row for both mouse and keyboard. */
const itemStateClass =
  "data-[highlighted]:bg-brand-wash data-[highlighted]:text-brand-ink data-[disabled]:pointer-events-none data-[disabled]:opacity-50"

/**
 * The destructive row: the measured destructive ink at rest and its own wash under
 * the highlight, rather than the brand's. It is the one row in a quiet menu that
 * wears colour, and per §10 it does NOT open an "are you sure?" — it commits and
 * offers `undoToast` for ten seconds.
 */
const destructiveItemStateClass =
  "text-destructive-ink data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive-ink data-[disabled]:pointer-events-none data-[disabled]:opacity-50"

type ItemVariant = "default" | "destructive"

/**
 * A trailing chord on a row (⌘K, Esc). Latin keys, so it stays LTR in Arabic.
 *
 * Written as a CHILD of the row, which is the shape every call site already
 * uses — `<DropdownMenuItem>Download<DropdownMenuShortcut>⌘D</…></…>` — and
 * DropdownMenuItem lifts it out of the label span for that to mean anything;
 * see the note there.
 */
const DropdownMenuShortcut = ({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) => (
  <span
    data-slot="dropdown-shortcut"
    className={cn("ms-auto shrink-0 ps-3", className)}
    {...props}
  >
    {/* `dir` goes on the INNER span, never the one carrying `ms-auto`. A
        logical margin resolves against the ELEMENT'S OWN direction: with
        dir="ltr" on the outer span, margin-inline-start is margin-left in an
        Arabic menu too, so the auto margin absorbs the free space on the wrong
        side and the chord freezes where it sat (measured: 116.5px short of the
        row's inline end in RTL). Direction-neutral outside, LTR inside, where
        the Latin key names actually need it. */}
    <span dir="ltr" className="numeric text-xs tracking-widest text-muted-foreground">
      {children}
    </span>
  </span>
)

/** A shortcut written as a child, so it can be pulled out of the label span. */
const isShortcut = (node: React.ReactNode) =>
  React.isValidElement(node) && node.type === DropdownMenuShortcut

const DropdownMenuItem = ({
  className,
  variant = "default",
  icon,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  variant?: ItemVariant
  /** A leading glyph. It rides the row's ink, so the row lights as one thing. */
  icon?: React.ReactNode
}) => {
  /**
   * THE LABEL AND THE CHORD ARE TWO FLEX ITEMS, not one.
   *
   * The label has to truncate, so it is wrapped in `min-w-0 truncate` — and
   * that span computes to display:block, which made it a container rather than
   * a sibling: a shortcut written inside it had nothing for its
   * margin-inline-start:auto to push against and set flush against the label
   * ("Download the receipt⌘D"), 122px short of the row's end. Lifting it out
   * here keeps the natural JSX and gives the chord the row's own flex line, so
   * `ms-auto` pushes it to the inline end and the label truncates against it
   * rather than through it.
   */
  const nodes = React.Children.toArray(children)
  const shortcut = nodes.filter(isShortcut)
  const label = nodes.filter((node) => !isShortcut(node))

  return (
    <DropdownMenuPrimitive.Item
      data-slot="dropdown-item"
      data-variant={variant}
      className={cn(
        itemClass,
        variant === "destructive" ? destructiveItemStateClass : itemStateClass,
        /* The chord takes the lane the tick would have used, so it ends where a
           tick ends (end-2) instead of stopping 32px short of the edge. A row
           cannot hold both: an Item has no indicator. */
        shortcut.length > 0 && "pe-2",
        /* The glyph is quiet until the row is live, then it comes with it — a
           coloured strip with a grey icon left behind on it reads as a mistake. */
        variant === "default" &&
          "[&>svg]:text-muted-foreground data-[highlighted]:[&>svg]:text-brand-ink",
        className
      )}
      {...props}
    >
      {/* Slottable, because a row can be `asChild` AND have an icon.
          With `asChild`, Radix's Slot demands exactly ONE element child — and
          this row renders three (icon, label, shortcut). That threw
          "Primitive.div failed to slot onto its children" and the error
          boundary replaced the WHOLE page, on every Actions menu that held a
          link: building, unit and contract records all crashed on open.
          Slottable tells Slot which child is the real one, so the caller's
          <Link> receives the row's props and the icon and chord ride along
          inside it. */}
      {icon}
      <SlotPrimitive.Slottable>
        <span className="min-w-0 truncate">{label}</span>
      </SlotPrimitive.Slottable>
      {shortcut}
    </DropdownMenuPrimitive.Item>
  )
}

/** A row that is on or off. The tick is the state; the label never moves. */
const DropdownMenuCheckboxItem = ({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) => (
  <DropdownMenuPrimitive.CheckboxItem
    data-slot="dropdown-checkbox-item"
    className={cn(itemClass, itemStateClass, className)}
    {...props}
  >
    <span className="min-w-0 truncate">{children}</span>
    <DropdownMenuPrimitive.ItemIndicator className="absolute end-2 flex items-center">
      <CheckIcon className="size-4 text-brand-ink" aria-hidden />
    </DropdownMenuPrimitive.ItemIndicator>
  </DropdownMenuPrimitive.CheckboxItem>
)

/** One of a set. Same tick as the select panel's, for the same reason. */
const DropdownMenuRadioItem = ({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) => (
  <DropdownMenuPrimitive.RadioItem
    data-slot="dropdown-radio-item"
    className={cn(itemClass, itemStateClass, "data-[state=checked]:font-medium", className)}
    {...props}
  >
    <span className="min-w-0 truncate">{children}</span>
    <DropdownMenuPrimitive.ItemIndicator className="absolute end-2 flex items-center">
      <CheckIcon className="size-4 text-brand-ink" aria-hidden />
    </DropdownMenuPrimitive.ItemIndicator>
  </DropdownMenuPrimitive.RadioItem>
)

const DropdownMenuLabel = ({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) => (
  <DropdownMenuPrimitive.Label
    data-slot="dropdown-label"
    className={cn("label-caps px-2 pt-1.5 pb-1 text-muted-foreground", className)}
    {...props}
  />
)

/**
 * THE LEDGER RULE as a menu divider: the same hairline, the same 1rem inset from
 * the inline-start edge, that underlines a page title and a table header band.
 * The `ledger-rule` utility zeroes the border box and draws only a block-start
 * edge, so it works on Radix's div exactly as it does on an <hr>.
 */
const DropdownMenuSeparator = ({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) => (
  <DropdownMenuPrimitive.Separator
    data-slot="dropdown-separator"
    className={cn("ledger-rule my-1", className)}
    {...props}
  />
)

const DropdownMenuSubTrigger = ({
  className,
  icon,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubTrigger> & {
  /** The same leading glyph an Item takes, so a row that happens to open a
   *  submenu still reads as a sibling of the rows above it rather than as a
   *  different kind of thing. Optional: a submenu whose siblings carry no
   *  glyph passes none. */
  icon?: React.ReactNode
}) => (
  <DropdownMenuPrimitive.SubTrigger
    data-slot="dropdown-sub-trigger"
    className={cn(
      itemClass,
      itemStateClass,
      "data-[state=open]:bg-brand-wash",
      /* The glyph is quiet until the row is live, then it comes with it —
         the Item's own rule, restated so the two row kinds cannot drift. */
      "[&>svg:first-child]:text-muted-foreground data-[highlighted]:[&>svg:first-child]:text-brand-ink",
      className
    )}
    {...props}
  >
    {icon}
    <span className="min-w-0 truncate">{children}</span>
    {/* The one glyph that has to mirror. An arrow is a shape, and a shape cannot
        be flipped by a logical property, so it is turned over under RTL — the
        same treatment every other directional icon in the app gets. */}
    <ChevronRightIcon
      aria-hidden
      className="absolute end-2 size-4 text-muted-foreground rtl:rotate-180"
    />
  </DropdownMenuPrimitive.SubTrigger>
)

const DropdownMenuSubContent = ({
  className,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.SubContent>) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.SubContent
      data-slot="dropdown-sub-content"
      sideOffset={sideOffset}
      className={cn(
        /* Same composition as the root panel: the control-panel dress under
           the shared glass surface, so a submenu is its parent's twin. */
        CONTROL_PANEL,
        popoverSurfaceClass,
        popoverClampClass,
        "min-w-44",
        /* ONE motion string, both directions (overlay.tsx): the open pair and
           the CLOSE pair — fade-out AND zoom-out-95 — so the menu leaves the
           way it arrived instead of being cut. It lands after CONTROL_PANEL,
           whose own closed half was missing the zoom. */
        popoverMotionClass,
        className
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
)

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
