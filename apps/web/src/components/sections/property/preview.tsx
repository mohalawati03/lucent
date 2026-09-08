import { getLocale, getTranslations } from "next-intl/server"

import { Reveal } from "@/components/motion/reveal"
import {
  FeatureExplorer,
  type ExplorerItem,
} from "@/components/sections/property/feature-explorer"
import { Section } from "@/components/shared/section"
import { SectionHeading } from "@/components/shared/section-heading"

/**
 * Portals leads, so the window opens on the workspace root — the one capture
 * whose address is the bare domain with no path after it. The other four keep
 * their order behind it. Every downstream ordering (tab row, crossfade stack,
 * auto-rotation, initial selection) reads this list, and each shot is looked
 * up by key, so the mapping of capture → label → path cannot drift.
 */
const FEATURES = ["portals", "units", "rent", "maintenance", "statements"] as const

/* Three more views, named by the founder: the brand settings, the tenant
   register, and the new-request dialog mid-entry — each a real capture in
   both workspace languages, like everything else here. */
const EXTRAS = ["brand", "tenants", "request"] as const

/**
 * Real captures of the workspace, one per capability. `path` is the route
 * the shot was actually taken at, so the chrome never claims a screen the
 * image does not show. Every screen was captured twice, once with the
 * workspace in English and once with it in Arabic, so an Arabic visitor is
 * never shown an English product under an Arabic heading.
 */
const SHOTS: Record<
  (typeof FEATURES)[number],
  { src: string; ar: string; path: string }
> = {
  units: {
    src: "/images/platform/contract-detail-en.png",
    ar: "/images/platform/contract-detail-ar.png",
    path: "/contracts",
  },
  rent: {
    src: "/images/platform/cheque-calendar-en.png",
    ar: "/images/platform/cheque-calendar-ar.png",
    path: "/cheques",
  },
  maintenance: {
    src: "/images/platform/maintenance-board-en.png",
    ar: "/images/platform/maintenance-board-ar.png",
    path: "/maintenance",
  },
  statements: {
    src: "/images/platform/reports-hub-en.png",
    ar: "/images/platform/reports-hub-ar.png",
    path: "/reports",
  },
  portals: {
    src: "/images/platform/dashboard-overview-en.png",
    ar: "/images/platform/dashboard-overview-ar.png",
    // The overview IS the workspace root; "/overview" is the sidebar item's
    // label, not a route, and the chrome must never show a URL that 404s.
    path: "/",
  },
}

const EXTRA_SHOTS: Record<(typeof EXTRAS)[number], { src: string; ar: string; path: string }> = {
  brand: {
    src: "/images/platform/settings-branding-en.png",
    ar: "/images/platform/settings-branding-ar.png",
    path: "/settings/branding",
  },
  tenants: {
    src: "/images/platform/tenants-list-en.png",
    ar: "/images/platform/tenants-list-ar.png",
    path: "/tenants",
  },
  request: {
    src: "/images/platform/maintenance-new-en.png",
    ar: "/images/platform/maintenance-new-ar.png",
    path: "/maintenance",
  },
}

/**
 * The proof, right under the hero: five capabilities the visitor can drive,
 * each showing the real screen behind it inside the framed product window.
 * The captures load EAGERLY by design (FeatureExplorer sets loading="eager"):
 * the deck auto-advances through all eight within 40s and a mid-spring
 * pop-in read as glitching (founder). The cost is ~1MB of below-fold images
 * competing with the page load — accepted for the smooth deck.
 */
export async function PropertyPreview() {
  const locale = await getLocale()
  const t = await getTranslations("property.features")
  const explorer = await getTranslations("property.explorer")
  const showcase = await getTranslations("property.showcase")

  const items: ExplorerItem[] = FEATURES.map((key) => {
    const shot = SHOTS[key]
    return {
      key,
      title: t(`${key}.title`),
      src: locale === "ar" ? shot.ar : shot.src,
      alt: showcase(`alt.${key}`),
      path: shot.path,
    }
  })

  for (const key of EXTRAS) {
    const shot = EXTRA_SHOTS[key]
    items.push({
      key,
      title: showcase(`tabs.${key}.title`),
      src: locale === "ar" ? shot.ar : shot.src,
      alt: showcase(`tabs.${key}.alt`),
      path: shot.path,
    })
  }

  return (
    <Section>
      <Reveal>
        <SectionHeading eyebrow={explorer("eyebrow")} title={explorer("title")} />
      </Reveal>
      <Reveal delay={0.12} className="mt-16">
        <FeatureExplorer items={items} />
      </Reveal>
    </Section>
  )
}
