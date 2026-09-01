import { getTranslations } from "next-intl/server"

import { LucentMark } from "@/components/auth/lucent-signature"
import { cn } from "@/lib/utils"

import { OrgLogo } from "./org-logo"
import { RAIL_LOGO } from "./rail-metrics"

/**
 * The client's brand owns the workspace (§6), so their logo and name sit at
 * the top of every shell — never Lucent's. A logo is optional until they upload
 * one, and the monogram stands in without leaving a hole.
 *
 * In the Figma the mark is a 56px square above the rail's white pill, with no
 * name beside it: at 76px wide the column has room for the logo and nothing
 * else, and the office's own logo is precisely the identity that has to survive
 * there. The name returns as soon as the rail is widened
 * (`group-data-[expanded]/rail`), and it is sr-only rather than absent while
 * hidden, so the link wrapping this mark keeps "the office's name" as its
 * accessible name at every width.
 *
 * The `group-data-[expanded]/rail` variant matches nothing on the portal header
 * and the mobile bar, where this same component renders with no rail above it —
 * so `size` is a prop rather than a constant, and those call sites keep the
 * small inline mark they were built around.
 */
export const OrgMark = async ({
  name,
  logoUrl,
  wideLogoUrl = null,
  className,
  size = "inline",
}: {
  name: string
  logoUrl: string | null
  /** THE WIDE VARIANT (founder, note 48): the office's horizontal lockup, an
   *  optional second branding asset. Consulted only at `rail` size — when it
   *  is present the lockup stands alone in place of mark-plus-name (a
   *  horizontal logo already IS the name), and when it is absent, or at
   *  `inline` size, nothing changes. Callers read it off the org row
   *  defensively (see sidebar.tsx), so passing null forever costs nothing. */
  wideLogoUrl?: string | null
  className?: string
  /** `rail` is the design's 56px square; `inline` is the 28px mark the portal
   *  header and the phone bar carry beside other controls. */
  size?: "rail" | "inline"
}) => {
  const t = await getTranslations("chrome")
  const rail = size === "rail"
  const wide = rail && Boolean(wideLogoUrl)
  const box = rail ? RAIL_LOGO : "size-7"

  return (
    <span
      className={cn("flex min-w-0 items-center", rail ? "gap-3" : "gap-2", className)}
    >
      {wide && wideLogoUrl ? (
        /* The lockup rides at the round mark's own height so the rail's head
           keeps one rhythm whichever asset the office owns; w-auto lets the
           aspect breathe and the cap keeps a very long lockup from pushing
           past the expanded rail's width. */
        <OrgLogo
          wide
          src={wideLogoUrl}
          alt={t("logoAlt", { org: name })}
          className="h-12 w-auto max-w-44 shrink-0 object-contain"
        />
      ) : logoUrl ? (
        <OrgLogo
          src={logoUrl}
          alt={t("logoAlt", { org: name })}
          className={cn(
            "shrink-0 object-contain",
            rail ? "rounded-2xl" : "rounded-md",
            box,
          )}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "flex shrink-0 items-center justify-center",
            /* No uploaded logo: the DEFAULT mark — the Lucent flower — stands
               in, never a bare initial (founder: a letter beside the name read
               as a broken avatar, not an identity). On the RAIL the plate
               cannot be `bg-primary`: the rail IS the brand now, so a primary
               square on it is a navy square on a navy field. It takes the same
               porcelain-on-rail treatment the active destination does, which
               is legible for every office by construction. Inline (the portal
               header, the phone bar) still sits on a light plane, so it keeps
               the brand fill. */
            rail
              ? "bg-rail-active text-rail-active-foreground"
              : "bg-primary text-primary-foreground",
            rail ? "rounded-2xl" : "rounded-md",
            box,
          )}
        >
          <LucentMark className={rail ? "size-7" : "size-4"} />
        </span>
      )}
      {/* sr-only, not hidden: the link wrapping this mark keeps "the office's
          name" as its accessible name at every rail width. When the wide
          lockup stands, the name stays sr-only at EVERY width — the lockup is
          the office's name in its own hand, and a caption under a wordmark
          says everything twice. */}
      <span
        className={cn(
          "truncate font-semibold",
          wide
            ? "sr-only"
            : rail
              ? "sr-only text-base group-data-[expanded]/rail:not-sr-only"
              : "text-sm",
        )}
      >
        {name}
      </span>
    </span>
  )
}
