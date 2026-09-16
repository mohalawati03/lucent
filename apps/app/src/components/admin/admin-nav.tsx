import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { PreferenceControls } from "@/components/preferences/preference-controls"
import { cn } from "@/lib/utils"

/**
 * The section switcher for the admin surface, rendered at the head of each page
 * (the bare backbone layout owns only the shell and the gate, so the navigation
 * lives here, in the pages I own). It carries the language and theme controls
 * too: a platform admin has no users row to hold a language preference, so the
 * cookie-backed switcher is their only way into Arabic.
 */

type Section = "overview" | "organizations" | "cancellations" | "subscribers"

export async function AdminNav({ active }: { active: Section }) {
  const t = await getTranslations("admin.nav")

  const tabs: { key: Section; href: string; label: string }[] = [
    { key: "overview", href: "/admin", label: t("overview") },
    { key: "organizations", href: "/admin/organizations", label: t("organizations") },
    { key: "cancellations", href: "/admin/cancellations", label: t("cancellations") },
    { key: "subscribers", href: "/admin/subscribers", label: t("subscribers") },
  ]

  return (
    <nav
      aria-label={t("brand")}
      className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3"
    >
      <ul className="flex flex-wrap items-center gap-1">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link
              href={tab.href}
              aria-current={active === tab.key ? "page" : undefined}
              className={cn(
                "inline-flex h-8 items-center rounded-md px-3 text-sm font-medium transition-colors pointer-coarse:h-11",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                active === tab.key
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
      <PreferenceControls />
    </nav>
  )
}
