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
  { key: "product", href: "/features" },
  /* Pricing is a page of its own again (the Oct 2026 spec puts /pricing
     first in its build order); FAQ stepped down to the footer to make the
     room, as the spec's navigation has no FAQ. */
  { key: "pricing", href: "/pricing" },
  { key: "about", href: "/about" },
  /* joined the bar 2026-09-09 (founder): with every "Join us now" pointing
     at /subscribe, the header carried no path to a human at all. */
  { key: "contact", href: "/contact" },
] as const

export async function SiteHeader() {
  const t = await getTranslations("nav")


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
                    /* the two modules and the developer portal first (the
                       Oct 2026 spec's pages), then the platform overview and
                       the live demo */
                    children: [
                      { label: t("rental"), hint: t("rentalHint"), href: "/rental", icon: "rental" as const },
                      { label: t("sales"), hint: t("salesHint"), href: "/sales", icon: "sales" as const },
                      {
                        label: t("developers"),
                        hint: t("developersHint"),
                        href: "/developers",
                        icon: "developers" as const,
                      },
                      {
                        label: t("features"),
                        hint: t("featuresHint"),
                        href: "/features",
                        icon: "overview" as const,
                      },
                      { label: t("demo"), hint: t("demoHint"), href: "/live-demo", icon: "demo" as const },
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
          {/* the site's one action (the Oct 2026 spec): a demo. Subscribing
              online stays a step away, on /pricing. */}
          <span className="cta-pulse ms-2 hidden rounded-full lg:inline-flex">
            <Button variant="luminous" className="px-4" asChild>
              <Link href="/demo">{t("bookDemo")}</Link>
            </Button>
          </span>
          <MobileNav />
        </div>
      </div>
    </ScrollHeader>
  )
}
