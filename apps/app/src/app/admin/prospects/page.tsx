import { ProspectsBoard } from "@/components/admin/prospects-board"
import type { Locale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { listProspects } from "@/lib/admin-prospects"

/**
 * Lucent's sales pipeline (0052) — see components/admin/prospects-board.tsx.
 * ?stage= filters it; ?open=<id> (the link in a new-prospect notification)
 * opens that prospect on arrival.
 */
export default async function AdminProspectsPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; open?: string }>
}) {
  const [{ stage, open }, locale, prospects] = await Promise.all([
    searchParams,
    resolveLocale() as Promise<Locale>,
    listProspects(),
  ])

  return <ProspectsBoard prospects={prospects} stageParam={stage} open={open} locale={locale} />
}
