import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { Showcase } from "@/components/showcase/showcase"
import { resolveLocale } from "@/i18n/locale"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("ui.showcase")
  return { title: t("title") }
}

/**
 * /showcase — the design system's review gate (§4.3).
 *
 * It lives inside the (staff) shell, so it wears the real sidebar, the real
 * sticky top bar and the real content column, and it inherits the workspace's
 * language exactly as every other staff page does: the founder reviews the
 * Arabic by switching the language in the top bar, not by visiting a second URL.
 * The workspace has no locale path segment (§5) and this page does not invent
 * one.
 *
 * It is deliberately NOT in `components/workspace/nav.ts`. Nothing links to it;
 * it is reached by typing the address.
 *
 * ── BEFORE PRODUCTION ────────────────────────────────────────────────────────
 * Delete this route, or gate it behind a platform-admin check. Every member of
 * every office can currently open it, and although it exposes no customer data
 * (every figure on it is invented), it is an internal document and it does not
 * belong in a customer's workspace.
 */
export default async function ShowcasePage() {
  const locale = await resolveLocale()

  return <Showcase locale={locale} />
}
