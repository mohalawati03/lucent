import { getTranslations } from "next-intl/server"

import { LucentLogo } from "@/components/brand/logo"
import { LocaleSwitcher } from "@/components/locale-switcher"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

export async function SiteHeader() {
  const t = await getTranslations("nav")

  return (
    <header className="border-border/60 bg-background/80 sticky top-0 z-50 w-full border-b backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="Lucent">
          <LucentLogo />
        </Link>
        <nav className="text-muted-foreground hidden items-center gap-6 text-sm md:flex">
          <a href="#solutions" className="hover:text-foreground transition-colors">
            {t("solutions")}
          </a>
          <a href="#about" className="hover:text-foreground transition-colors">
            {t("about")}
          </a>
          <a href="#contact" className="hover:text-foreground transition-colors">
            {t("contact")}
          </a>
        </nav>
        <div className="flex items-center gap-1.5">
          <LocaleSwitcher />
          <ThemeToggle />
          <Button size="sm" className="ms-2 hidden sm:inline-flex">
            {t("requestDemo")}
          </Button>
        </div>
      </div>
    </header>
  )
}
