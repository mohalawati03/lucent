import { LogOutIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { signOut } from "@/app/(auth)/actions"
import { Avatar } from "@/components/ui/avatar"
import { Tooltip } from "@/components/ui/tooltip"
import { DrawerClose } from "@/components/workspace/mobile-drawer"
import { resolveLocale } from "@/i18n/locale"
import { resolveThemeChoice } from "@/lib/theme-preference"
import { cn } from "@/lib/utils"

import type { ProductRole } from "@/lib/auth"
import { LucentMark } from "@/components/auth/lucent-signature"

import { NavLink } from "./nav-link"
import type { OrgModule } from "@/lib/modules"
import { railEntriesFor } from "./nav"
import { OrgMark } from "./org-mark"
import { RailCluster } from "./rail-cluster"
import { HelpTour } from "./help-tour"
import { RailNav } from "./rail-nav"
import {
  RAIL_BUTTON_SKIN,
  RAIL_GAP,
  RAIL_FOOT_BUTTON,
  RAIL_FOOT_GAP,
  RAIL_FOOT_GLYPH_BOX,
  RAIL_FOOT_LABEL,
  RAIL_FOOT_LABEL_TEXT,
  RAIL_GLYPH,
} from "./rail-metrics"
import { SidebarExpandToggle, SidebarRail } from "./sidebar-state"
import { UserMenu } from "./user-menu"

/**
 * THE ONE WORKSPACE RAIL (§5), rebuilt to the founder's Figma.
 *
 * Three parts, top to bottom, exactly as drawn: the office's own mark (56px,
 * never Lucent's), a WHITE PILL at radius 54 holding the navigation as 60px
 * circular icon buttons, and a foot cluster of 48px circles sitting directly on
 * the warm canvas — the way out of the rail, the way out of the app, and the
 * person. The column itself is transparent; the white is the pill.
 *
 * ── what is here that the Figma does not draw, and why ──────────────────────
 *
 * FOURTEEN destinations, not the Figma's nine. Losing a destination is a
 * behaviour change, so every section this person's role can reach is in the
 * pill; the pill scrolls when a short viewport cannot hold them all, and the lit
 * button scrolls itself into view. The five clusters the previous skin divided
 * with a hairline are now divided by a gap alone: the Figma has no dividers in
 * its rail, and the retired ledger rule leaves with them.
 *
 * THE EXPAND TOGGLE, first in the foot cluster. Icon-only is the design and it
 * ships as the default; the brief's other demand — that an untrained office
 * manager of 55 can operate it — is answered rather than traded away, by a
 * focus-reachable tooltip on every button and by this control, which widens the
 * rail to show the labels for good and remembers the choice in the cookie.
 *
 * ── what LEFT the rail ──────────────────────────────────────────────────────
 *
 * The create menu and the scope selector moved to the header. Neither can live
 * in a 76px column of circles, and both are better placed there anyway: the
 * scope narrows the whole workspace, which is what the header states.
 *
 * Below lg this same column fills the mobile drawer, always in its labelled
 * form — an icon-only strip inside an overlay panel is nobody's idea of
 * navigation.
 */
export type RailChrome = {
  orgName: string
  logoUrl: string | null
  logoWideUrl: string | null
  userName: string | null
  avatarUrl: string | null
  /**
   * STAFF ONLY, and optional for exactly that reason. A portal person holds no
   * public.users row and therefore no product role; the portal shell brings its
   * own `destinations` and `roleLabel` instead, so this field is never read on
   * their path and no role is ever synthesised on their behalf.
   */
  propertyRole?: ProductRole | null
  /** STAFF ONLY, like the role: the modules the office sees (0071). */
  modules?: OrgModule[]
}

/**
 * ONE DESTINATION IN THE RAIL, AS DATA — the seam that lets a second shell wear
 * this exact column without copying a line of it.
 *
 * The labels arrive ALREADY TRANSLATED and the glyphs already RENDERED, exactly
 * the way RailCluster's items have always arrived: the staff list reads
 * `property.*` and a portal's reads `portal.*`, so the namespace is the
 * caller's business and this file stops needing to know which product it draws.
 * Nothing about the staff render changes — with no list passed this component
 * still builds it from railEntriesFor below, same order, same keys, same icons.
 */
export type RailDestination =
  | {
      kind: "link"
      href: string
      label: string
      icon: React.ReactNode
      exact?: boolean
      /** The founder's deliberate breath (note 12) above the list's tail. */
      spacedAbove?: boolean
    }
  | {
      kind: "cluster"
      key: string
      label: string
      icon: React.ReactNode
      items: { href: string; label: string; icon: React.ReactNode }[]
    }

export const WorkspaceSidebar = async ({
  chrome,
  destinations,
  navLabel,
  roleLabel,
  showGuide = true,
  profileHref = "/profile",
  signOutAction = signOut,
  support = false,
}: {
  chrome: RailChrome
  /** Omitted: the staff list, role-filtered, exactly as before. */
  destinations?: RailDestination[]
  /** The aside's accessible name. Omitted: the workspace's own. */
  navLabel?: string
  /** The line under the person's name in the user menu, already translated. */
  roleLabel?: string
  /** The guide's topics point at staff header controls; a portal turns it off. */
  showGuide?: boolean
  /** null drops the profile item — a portal person has no profile route. */
  profileHref?: string | null
  /** The foot's sign-out action. Omitted: the workspace's own. */
  signOutAction?: () => Promise<void>
  /** Lucent's support line in the user menu — the staff workspace only. */
  support?: boolean
}) => {
  const [locale, theme, t, tProperty, tRoles] = await Promise.all([
    resolveLocale(),
    resolveThemeChoice(),
    getTranslations("chrome"),
    getTranslations("property"),
    getTranslations("roles"),
  ])

  /* `??`, so the staff list is BUILT only when no caller brought one: a portal
     render never calls railEntriesFor and never reads a role off the chrome. */
  const entries: RailDestination[] =
    destinations ??
    railEntriesFor(chrome.propertyRole ?? null, chrome.modules).map((entry) =>
      entry.kind === "link"
        ? {
            kind: "link" as const,
            href: entry.item.href,
            label: tProperty(entry.item.key),
            icon: <entry.item.Icon className={RAIL_GLYPH} aria-hidden />,
            exact: entry.item.exact,
            spacedAbove: entry.item.href === "/settings",
          }
        : {
            kind: "cluster" as const,
            key: entry.key,
            label: tProperty(entry.key),
            icon: <entry.Icon className={RAIL_GLYPH} aria-hidden />,
            items: entry.items.map((item) => ({
              href: item.href,
              label: tProperty(item.key),
              icon: <item.Icon className="size-4" aria-hidden />,
            })),
          },
    )
  /* The rail sits at the inline-START, so it is at the left of the viewport in
     English and at the right in Arabic. Radix's tooltip `side` is physical, so
     the direction is read once here and handed down. */
  const side = locale === "ar" ? "left" : "right"

  /* THE WIDE LOCKUP (founder, note 48). The chrome carries it from the
     organisations row now that the settings surface stores it (0039 + the
     Branding tab's wide field); null — nothing uploaded yet, or the column
     not deployed — keeps the round mark + name, so this assumes nothing
     about which database shape is live. */
  const logoWideUrl = chrome.logoWideUrl

  return (
    <SidebarRail label={navLabel ?? t("sidebar")}>
      {/* THE MARK ABOVE THE PILL (founder, note 12): the Lucent flower stands
          on the beige at the head of the rail COLUMN, clearly OUTSIDE the
          white pill — its own row, a deliberate mb-3 on top of the column's
          gap, and the pill's rounded top begins below it. The mark stands at
          size-12 (notes 31 then 36: two steps more present than the first
          cut) — still inside the pill's 60px circles, so the rail keeps its
          width. In the drawer the same row carries the close X.

          EXPANDED, the head DOES NOT CHANGE (founder, note 25: "REMOVE the
          text… keep the SAME logo as icons-only, nothing changes, unless the
          user uploads a full-width logo"). Note 48's name-beside-the-mark is
          reversed: with no wide lockup uploaded the flower simply STAYS — one
          static mark at both widths, no swap, no office name text. Only an
          uploaded wide lockup replaces it, and then the lockup stands ALONE
          (a horizontal logo already IS the name; org-mark.tsx keeps the name
          sr-only under it). The drawer counts as the expanded rail here,
          exactly as it does for the labels.

          When the lockup exists, THE SWAP IS A CROSSFADE, not a display flip
          (founder, note 36: "not a powerpoint slide"). Both marks stay
          mounted in one grid cell; opacity and a whisper of scale carry the
          handover in the same 200ms the rail's width rides, and visibility —
          included in the transition so it holds until the fade lands — is
          what takes the resting mark out of the accessibility tree and
          hit-testing. Reduced motion swaps instantly. */}
      <div className="mb-3 flex w-full shrink-0 items-center justify-center max-lg:justify-between">
        {logoWideUrl ? (
          <span className="grid min-w-0 items-center justify-items-center">
            <span
              className={cn(
                "flex items-center justify-center [grid-area:1/1]",
                "transition-[opacity,scale,visibility] duration-200 ease-out motion-reduce:transition-none",
                "group-data-[expanded]/rail:invisible group-data-[expanded]/rail:scale-95 group-data-[expanded]/rail:opacity-0"
              )}
            >
              <LucentMark aria-hidden className="text-ink size-12 shrink-0" />
            </span>
            <span
              className={cn(
                "invisible flex min-w-0 scale-95 items-center opacity-0 [grid-area:1/1]",
                "transition-[opacity,scale,visibility] duration-200 ease-out motion-reduce:transition-none",
                "group-data-[expanded]/rail:visible group-data-[expanded]/rail:scale-100 group-data-[expanded]/rail:opacity-100"
              )}
            >
              <OrgMark
                name={chrome.orgName}
                logoUrl={chrome.logoUrl}
                wideLogoUrl={logoWideUrl}
                size="rail"
              />
            </span>
          </span>
        ) : (
          /* No wide lockup: the flower at BOTH widths (note 25 — "nothing
             changes"). max-lg re-inks it for the drawer, whose panel is the
             navy rail surface where the day ink would vanish. */
          <LucentMark
            aria-hidden
            className="text-ink max-lg:text-rail-foreground size-12 shrink-0"
          />
        )}
        <DrawerClose className="lg:hidden" />
      </div>

      {/* THE PILL, starting after the mark and ending at the guide row
          (founder). At lg+ this box is the rail surface — white by day, the
          office's deep field by night — rounded at the pinned 42 (note 47,
          below) and floated off
          the beige by a soft shadow (light only: the dark rail is a field,
          not a floater, and stays exactly as it was). No flex-1: the pill
          HUGS its content now, so it ends where its last row ends instead of
          stretching to meet the foot cluster. In the drawer the aside itself
          is the rail-coloured panel, so this wrapper goes transparent there
          and adds nothing. */}
      {/* THE NAV inside the pill: the buttons stacked back to back exactly as
          the export has them — the circles read as separated because a 24px
          glyph in a 60px circle is mostly air, not because anything sits
          between them. RailNav's 14px of inline padding (constant at both
          widths since note 20) is also what centres
          them: the row is the full width of its content box, which is the
          button. The nav no longer stretches, and its rows hold ONE fixed
          56px rhythm at both rail widths (note 47) — on a short screen the
          overflowing edge fades and the excess scrolls behind that fade
          (rail-nav.tsx), which is also where the travelling selection
          indicator lives. */}
      {/* A person holding no property role reaches no sections at all (§2), and
          an empty white pill is a shape with nothing in it. The whole pill —
          surface and nav together — stands down; the rail keeps its mark and
          its foot. */}
      {entries.length > 0 && (
      <div
        data-tour="rail"
        className={cn(
          "flex min-h-0 w-full flex-col items-center",
          /* ONE radius for both widths (founder, note 47). rounded-rail's 54
             cannot survive the collapsed pill: on the 84px column the
             overlapping-curves rule scales it to 42, so expanding used to
             carry the corner from 42 to 54 mid-motion. 42 — the stadium the
             collapsed pill already wears — is the one radius both widths can
             actually hold, so it is pinned. */
          /* pt-2, not py-5 (founder, note 35): the first circle should start
             with the SAME air the circles keep at their sides. At the design
             size a 56-60px circle in the 84px column stands 12-14px off the
             pill's edge; 8px here + the nav's own 4-6px block padding
             (RAIL_PILL_PAD) is that same 12-14. */
          /* THE FOOT'S OPTICAL MARGIN (founder, note i): the last row's hover
             circle should keep an EVEN distance from the pill's rounded
             corner. The arithmetic makes that one exact number: a 56px
             circle centred in the 84px column sits 14px off each side, and
             the pill's 42px corner wraps a 28px-radius circle concentrically
             at exactly 42-28 = 14px too — so 14px under the last circle is
             the whole answer, and the old pb-5's 24px total was what pushed
             the circle 10px shy of the curve. 14 minus the nav's own block
             padding (4px, 6 on a tall screen — RAIL_PILL_PAD) is the 10/8
             split below. */
          "lg:bg-rail lg:text-rail-foreground lg:rounded-[2.625rem] lg:pt-2 lg:pb-2.5 [@media(min-height:900px)]:lg:pb-2",
          "lg:shadow-[0_2px_10px_rgb(0_0_0/0.03)] dark:lg:shadow-none", /* founder: "way less" — halved blur, half the ink */
          RAIL_GAP
        )}
      >
        <RailNav label={t("sections")}>
          {/* contents-only: a dissolved box takes no layout or position classes —
              the track's own [&>ul]:contents rule is the one that matters, and
              the old relative here contradicted the documented paint-order fix */}
          <ul className="[display:contents]">
            {entries.map((entry) => (
              <li
                key={entry.kind === "link" ? entry.href : entry.key}
                /* the founder's split (note 12): Settings and the guide row
                   FOLLOW the working doors after a deliberate breath — mt-14,
                   sized by the founder's eye (note 7 asked for a touch more
                   air than the first cut had), not a mt-auto pin, because the
                   pill hugs its content now and there is no leftover height
                   to pin anything across */
                /* THE CLUSTER ROW'S HEIGHT MOVED (founder, note 14). It used
                   to be granted here as
                   `group-data-[expanded]/rail:h-auto` — and an expand-keyed
                   height is removed in the FIRST frame of a collapse, so the
                   row snapped back to 56px while the sublist below it was
                   still animating shut and the sub-rows spilled over the next
                   destination for the length of the ride. rail-nav.tsx grants
                   it off the row's own content instead
                   (`[&>ul>li:has([data-rail-cluster])]:h-auto`), which is true
                   at both widths, so the row follows the fold continuously in
                   both directions. Nothing about the resting design changes:
                   a folded cluster is exactly its 56px header. */
                className={cn("w-full", entry.kind === "link" && entry.spacedAbove && "mt-14")}
              >
                {entry.kind === "link" ? (
                  <NavLink href={entry.href} exact={entry.exact} icon={entry.icon}>
                    {entry.label}
                  </NavLink>
                ) : (
                  <RailCluster label={entry.label} icon={entry.icon} items={entry.items} />
                )}
              </li>
            ))}
            {/* The guide walks the STAFF header's controls, so a shell that
                mounts none of them says so rather than offering a tour of
                buttons that are not there. */}
            {showGuide && (
              <li className="w-full">
                <HelpTour railRow />
              </li>
            )}
          </ul>
        </RailNav>
      </div>
      )}

      {/* THE FOOT. Three 48px circles on the canvas: open the rail, leave the
          app, and the person. The Figma draws the last two; the first is the
          legibility affordance the brief requires and it wears the same shape
          so it reads as part of the design.

          Sign out stays a PLAIN FORM posted to the server action — the app's
          one sign-out that works with JavaScript disabled. The user menu below
          it offers the same door for anyone who opened the menu first. */}
      {/* Expanded, the cluster takes the SAME 14px of inline padding the pill's
          nav takes (note 27's equal-edges arithmetic lives in rail-metrics.ts
          now — one constant px-3.5 at both widths since note 20),
          and each control puts its glyph in the pill's own 60px square — so the
          icons here and the icons above stand in one column and the words
          beside them start on one line. */}
      <div
        className={cn(
          "mt-auto flex w-full shrink-0 flex-col items-center",
          RAIL_FOOT_GAP,
          /* PINNED THROUGH THE WIDTH RIDE (founder, note 20): collapsed at
             lg this cluster keeps the column's own 84px box, parked at the
             inline-start, instead of spanning the aside — during the 200ms
             width transition the aside is momentarily wider than 84, and a
             full-width centred cluster re-centres its circles against every
             in-between width on every frame, which is the sideways lurch
             the founder saw. A fixed 84 at the start holds the circles
             still from the first frame of the collapse to the last;
             expanding hands back w-full immediately, and ITS px-3.5 start
             inset is constant while the width rides, so that direction
             never drifted. Same base-plus-expanded-override pattern as the
             aside's own width (sidebar-state.tsx); below lg the drawer
             keeps the plain w-full. */
          "lg:w-21 lg:self-start lg:group-data-[expanded]/rail:w-full",
          // lg only: in the DRAWER the panel's own px-3 already places every
          // row, and a second inset here would push the foot's icons 8px out of
          // the column the destinations above them stand in.
          "group-data-[expanded]/rail:items-stretch lg:group-data-[expanded]/rail:px-3.5",
          /* On the canvas rather than the navy, the rail-token skins these
             buttons wear would paint navy-on-nothing — so for exactly this
             cluster the rail tokens are re-pointed at the page ladder and
             every control keeps its classes. The drawer stays on the navy
             aside and keeps the real rail values.

             EVERY RE-POINTING HERE STAYS ON THE BRAND CHAIN (the standing
             colour law). --rail-active was --accent, a neutral wash;
             --rail-muted-foreground was --muted-foreground and --rail-accent
             was --accent, two more neutrals — and a re-pointing that quietly
             launders the brand out of a token is exactly how the black circle
             got into the rail in the first place. The quiet tone is
             --brand-ink (--org-ink by day, --org-ink-dark at night, each
             already fitted by contrast.ts to 4.5:1 against the surface this
             cluster stands on), so the foot's three glyphs carry the SAME
             office colour the fourteen glyphs in the pill above them carry
             (globals.css: --rail-muted-foreground rides --brand-ink now) and
             the column does not change temperature halfway down. The hover
             tone stays --foreground: a lift to the page's plain full-strength
             ink is what the note-22 ruling asks of these three rows, and it
             is the neutral end of the same ladder. One rule, every surface. */
          "lg:[--rail-foreground:var(--foreground)] lg:[--rail-muted-foreground:var(--brand-ink)] lg:[--rail-accent:var(--brand-wash)] lg:[--rail-active:var(--primary)] lg:[--rail-active-foreground:var(--primary-foreground)]",
        )}
      >
        <SidebarExpandToggle className="max-lg:hidden" />

        <form action={signOutAction} className="flex w-full justify-center">
          <Tooltip content={t("signOut")} side={side}>
            <button
              type="submit"
              aria-label={t("signOut")}
              className={cn(
                RAIL_BUTTON_SKIN,
                RAIL_FOOT_BUTTON,
                "group-data-[expanded]/rail:w-full group-data-[expanded]/rail:justify-start group-data-[expanded]/rail:gap-1",
              )}
            >
              <span className={RAIL_FOOT_GLYPH_BOX}>
                <LogOutIcon className={RAIL_GLYPH} aria-hidden />
              </span>
              {/* MOUNTED AT BOTH WIDTHS (founder, note 15). `hidden` on the
                  collapsed rail is what made the word leave in frame 1 while
                  the column spent 200ms closing; RAIL_FOOT_LABEL rides its own
                  box out over the same 200ms and the same ease-out, so the
                  exit is the entrance played backwards. */}
              <span aria-hidden className={RAIL_FOOT_LABEL}>
                <span className={RAIL_FOOT_LABEL_TEXT}>{t("signOut")}</span>
              </span>
            </button>
          </Tooltip>
        </form>

        <UserMenu
          name={chrome.userName}
          role={
            roleLabel ?? (chrome.propertyRole ? tRoles(chrome.propertyRole) : t("noRole"))
          }
          profileHref={profileHref}
          signOutAction={signOutAction}
          support={support}
          locale={locale}
          theme={theme}
          tooltipSide={side}
          /* THE FOOT AVATAR TAKES THE SAME FACE AS EVERY OTHER FACE
             (founder, note 25). It carries NO tint of its own — that is the
             point. The rail's foot and the profile field disagreeing about a
             faceless person is the report the founder has now sent back twice,
             and both times the cause was a call site passing its own fill.
             ui/avatar.tsx owns the treatment on its own plate layer now (a 20%
             wash of the org's --primary in --card, initials in --brand-ink), so
             this face and the settings faces are the same face by construction
             rather than by four files agreeing to import the same string. */
          avatar={
            <Avatar
              src={chrome.avatarUrl}
              name={chrome.userName}
              size="lg"
            />
          }
        />
      </div>
    </SidebarRail>
  )
}
