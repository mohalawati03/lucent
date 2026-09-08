import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { LucentMark } from "@/components/brand/logo"
import { Button } from "@/components/ui/button"
import { Link } from "@/i18n/navigation"

/* Without this the tab falls back to the layout's full marketing tagline -
   wrong register for an error page. The 404 status already blocks indexing;
   the robots line just makes the page's own intent explicit. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("notFound")
  return { title: t("title"), robots: { index: false } }
}

export default async function NotFound() {
  const t = await getTranslations("notFound")

  return (
    <main id="main" className="flex-1">
      <div className="flex min-h-[60svh] flex-col items-center justify-center px-4 py-20 text-center sm:px-6">
        <LucentMark className="text-muted-foreground/50 size-10" />
        <h1 className="text-h1 mt-8">{t("title")}</h1>
        <p className="text-lede text-muted-foreground mt-4 max-w-md text-balance">
          {t("body")}
        </p>
        <Button variant="outline" size="xl" className="mt-9" asChild>
          <Link href="/">{t("cta")}</Link>
        </Button>
      </div>
    </main>
  )
}
