import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { Button } from "@/components/ui/button"

export default async function NotFound() {
  const t = await getTranslations("notFound")

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col items-start justify-center gap-3 px-6">
      <h1 className="heading text-xl">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("body")}</p>
      <Button asChild className="mt-2">
        <Link href="/">{t("action")}</Link>
      </Button>
    </main>
  )
}
