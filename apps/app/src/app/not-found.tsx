import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { Button } from "@/components/ui/button"
import { getOrgContext } from "@/lib/org"

export default async function NotFound() {
  const t = await getTranslations("notFound")
  /* This page also serves UNRESOLVED SUBDOMAINS (requireOrgContext ->
     notFound()). There, "Go to your workspace" pointed at "/" of the same
     dead host - the 404 again, a loop with no exit for a mistyped slug. On a
     resolved org the in-app link stays; on a dead host the way out is the
     company site. */
  const org = await getOrgContext().catch(() => null)

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col items-start justify-center gap-3 px-6">
      <h1 className="heading text-xl">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("body")}</p>
      <Button asChild className="mt-2">
        {org ? (
          <Link href="/">{t("action")}</Link>
        ) : (
          <a href="https://lucentsuite.com">lucentsuite.com</a>
        )}
      </Button>
    </main>
  )
}
