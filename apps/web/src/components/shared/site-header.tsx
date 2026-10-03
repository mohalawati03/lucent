import { getTranslations } from "next-intl/server"

import { LucentLogo } from "@/components/brand/logo"
import { LocaleSwitcher } from "@/components/locale-switcher"
import { ScrollHeader } from "@/components/motion/scroll-header"
import { CurrencySwitcher } from "@/components/shared/currency-switcher"
import { MobileNav } from "@/components/shared/mobile-nav"
import { NavLinks } from "@/components/shared/nav-links"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

const NAV_ITEMS = [
  /* Platform carries a dropdown (founder, 2026-09-27): its overview, and the
     live demo — a private copy of the demo office, opened on a role picker
     (/demo forwards to the platform's demo host). */
  { key: "product", href: "/product" },
  /* no "Pricing" link here — the founder: pricing is part of the platform
     page, not a destination of its own. The pricing section's CTA stays the
     one door to /subscribe (the footer still deep-links the anchor). */
  { key: "about", href: "/about" },
  { key: "faq", href: "/faq" },
  /* joined the bar 2026-09-09 (founder): with every "Join us now" pointing
     at /subscribe, the header carried no path to a human at all. */
  { key: "contact", href: "/contact" },
] as const

export async function SiteHeader() {
  const t = await getTranslations("nav")
  const cta = await getTranslations("common.cta")

  return (
    <ScrollHeader>
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between ps-5 pe-3.5 sm:px-6">
        {/* ONE inline-start group: the logo with the nav right beside it —
            the founder's arrangement. justify-between then pushes the whole
            control set (currency, language, theme, CTA) to the inline-end
            as the only other child, instead of floating the nav in the
            middle. gap-6→8: breathing room that scales with the bar. */}
        <div className="flex items-center gap-6 lg:gap-8">
          <Link href="/" aria-label="Lucent">
            <LucentLogo />
          </Link>

          <NavLinks
            items={NAV_ITEMS.map(({ key, href }) => ({
              label: t(key),
              href,
              ...(key === "product"
                ? {
                    children: [
                      {
                        label: t("overview"),
                        hint: t("overviewHint"),
                        href: "/product",
                        icon: "overview" as const,
                      },
                      { label: t("demo"), hint: t("demoHint"), href: "/demo", icon: "demo" as const },
                    ],
                  }
                : {}),
            }))}
          />
        </div>

        {/* gap-1 below sm: with all four controls beside the logo, gap-1.5 +
            the switcher chevrons pushed the row to 398px on a 390px phone —
            the page scrolled sideways under every thumb. At an 18px base that
            margin went again, so the phone row also loses a little of the
            bar's own inline padding above. */}
        <div className="flex items-center gap-0.5 sm:gap-1.5">
          {/* FROM lg, WITH THE NAV LINKS (founder, phone pass). Below lg these
              three moved into the menu: on a 390px phone the bar carried the
              logo, three switchers and a hamburger, and it read as clutter
              rather than as chrome. They are preferences, not navigation, and
              the menu is where a reader looks for preferences. mobile-nav.tsx
              renders the same three — the two are mirrored, so exactly one
              copy exists at any width. */}
          <span className="hidden items-center gap-1.5 lg:flex">
            <CurrencySwitcher />
            <LocaleSwitcher />
            <ThemeToggle />
          </span>
          {/* FROM lg, WITH THE NAV LINKS. The bar carries a logo, three
              links, three controls and this pill, and at the site's new size
              that set stopped fitting a tablet — it ran 63px past a 768px
              viewport and the whole page scrolled sideways. Everything below
              lg now goes through the menu, which has carried this same action
              all along, so nothing is lost at any width and the bar is never
              a hamburger sitting next to the links it duplicates. */}
          <span className="cta-pulse ms-2 hidden rounded-full lg:inline-flex">
            <Button variant="luminous" className="px-4" asChild>
              <Link href="/subscribe">{cta("requestAccess")}</Link>
            </Button>
          </span>
          <MobileNav />
        </div>
      </div>
    </ScrollHeader>
  )
}
