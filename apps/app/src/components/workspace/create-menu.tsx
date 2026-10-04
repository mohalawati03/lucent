"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { BanknoteIcon, FileTextIcon, PlusIcon, TagIcon, UserSearchIcon, UsersIcon, WrenchIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import { Tooltip } from "@/components/ui/tooltip"
import { hasModule, type OrgModule } from "@/lib/modules"
import { cn } from "@/lib/utils"

import { HEADER_CIRCLE, HEADER_GLYPH } from "./rail-metrics"

/**
 * What the "n" shortcut dispatches. The floating "+" that used to own the
 * shortcut is gone (the Create action is here now), so the shortcut has to reach
 * THIS menu — one create surface, opened two ways.
 */
export const QUICK_ADD_EVENT = "lucent:quick-add"

/**
 * THE PRIMARY ACTION (§5), now the first of the header's two white circles.
 *
 * ── why it left the rail ────────────────────────────────────────────────────
 *
 * The Figma's rail is 76px of icon circles with no room for a labelled button,
 * and the Figma's header ends in two 70px white circles. The app has no
 * messaging feature, so the first of those two circles carries the create menu
 * instead — the app's one primary action, in the one place the design leaves for
 * a control that is not navigation. NOTHING WAS INVENTED to fill the slot the
 * Figma labels "messages", and nothing was dropped: these are the same four
 * create flows the quick-add "+" has always pointed at.
 *
 * The menu is the Dropdown primitive, so the keyboard behaviour (type-ahead,
 * arrow keys mapped through the DirectionProvider, Escape, focus returned to
 * the trigger) is Radix's and not four hand-written listeners, and the surface
 * is the app's one popover plane. The trigger carries a Tooltip that opens on
 * focus as well as hover, because the circle is a glyph alone.
 *
 * It renders only where there is something to create: a property role on a
 * writable organisation, exactly the condition the "+" and the "n" shortcut
 * already test (§11 — a lapsed subscription is read-only, never locked out).
 */

const ITEMS = [
  { key: "tenant", href: "/tenants/new", Icon: UsersIcon, module: "rental" },
  { key: "contract", href: "/contracts/new", Icon: FileTextIcon, module: "rental" },
  { key: "payment", href: "/payments/new", Icon: BanknoteIcon, module: "rental" },
  { key: "maintenance", href: "/maintenance/new", Icon: WrenchIcon, module: "rental" },
  // 0071: an office that sells creates listings and buyers, not tenancies
  { key: "listing", href: "/sales/new", Icon: TagIcon, module: "sales" },
  { key: "buyer", href: "/buyers/new", Icon: UserSearchIcon, module: "sales" },
] as const satisfies readonly { key: string; href: string; Icon: unknown; module: OrgModule }[]

export const CreateMenu = ({ modules }: { modules?: readonly OrgModule[] }) => {
  const items = ITEMS.filter((item) => hasModule(modules, item.module))
  const t = useTranslations("chrome")
  const tq = useTranslations("quickAdd")
  const router = useRouter()
  const label = t("createNew")
  const [open, setOpen] = React.useState(false)

  /* The "n" shortcut (§8.16). It used to open a menu hanging off the floating
     "+" in the corner; that button is gone, so the keystroke opens THIS one —
     the same four flows, the one create surface, and the keyboard route to it
     unchanged. The listener lives here rather than in the enhancements island so
     the shortcut and the menu can never disagree about what "new" means, and it
     is only mounted where the menu is: a property role on a writable org. */
  React.useEffect(() => {
    const onQuickAdd = () => setOpen(true)
    window.addEventListener(QUICK_ADD_EVENT, onQuickAdd)
    return () => window.removeEventListener(QUICK_ADD_EVENT, onQuickAdd)
  }, [])

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip content={label} side="bottom">
        <DropdownMenuTrigger
          aria-label={label}
          className={cn(
            HEADER_CIRCLE,
            "flex items-center justify-center rounded-full bg-card text-foreground",
            "transition-colors duration-150 motion-reduce:transition-none",
            "hover:bg-brand-wash hover:text-brand-ink",
            /* Open, it takes the same brand fill the search circle beside it
               wears, so the header's two "acted upon" states are one state.
               Keyed off this component's OWN `open` state, never the button's
               data-state: the Tooltip around this trigger slots its own
               data-state over the menu's during the asChild prop merge, so
               the attribute on the button says the TOOLTIP's state and
               "open" never lands there (measured, note 32). `open` is the
               same value that renders the menu, so the two cannot disagree. */
            open &&
              "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          )}
        >
          {/* The + makes a HALF TURN while the menu is open (founder, note 32,
              superseding note 20's 45°): 180° on the way in, visibly unwinding
              on close — one transition serves both directions, the same 200ms
              and rotate-180 grammar every disclosure caret in the app already
              speaks, and rotation only, so the circle never moves. Same hook
              as the fill above: the controlled `open`, because the trigger's
              data-state belongs to the Tooltip and never flips. */}
          <PlusIcon
            className={cn(
              HEADER_GLYPH,
              "transition-transform duration-200 motion-reduce:transition-none",
              open && "rotate-180",
            )}
            aria-hidden
          />
        </DropdownMenuTrigger>
      </Tooltip>
      {/* Anchored to the trigger's logical end, so it opens back under the
          header's own cluster in both directions rather than off the canvas. */}
      {/* No fixed width: the primitive's own min-w-52 sets the floor and the
          longest label ("New maintenance request", and its Arabic counterpart)
          sets the ceiling. */}
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {/* Navigation by onSelect rather than by anchor, the same way quick-add
            has always done it: DropdownMenuItem renders its own glyph and label
            wrapper, so it cannot take `asChild` and hold a <Link> as well. The
            cost is a row that cannot be middle-clicked into a new tab; it is
            noted in the report as a gap in the primitive rather than papered
            over with a second, forked menu item here. */}
        {items.map(({ key, href, Icon }) => (
          <DropdownMenuItem
            key={key}
            icon={<Icon aria-hidden />}
            onSelect={() => router.push(href)}
          >
            {tq(`items.${key}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
