import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { ArrowDownIcon } from "lucide-react"

import type { Locale } from "@/i18n/config"
import { cn } from "@/lib/utils"
import { formatDate, formatMoney } from "@/lib/format"

import { ChequeStatusBadge } from "@/components/property/contracts/status-badges"

export type ChainLink = {
  id: string
  cheque_number: string
  status: string
  due_date: string
  amount_baisa: number
}

/**
 * A bounced cheque's replacement history (§8.2 "preserve full history and the
 * chain of replacements"). Given the whole chain from origin to final, ordered,
 * it renders each cheque as a linked step with the current one marked. The
 * office can walk from the cheque that bounced to the one that finally cleared,
 * which is the evidence trail a bounced cheque needs in Oman (§8.2).
 *
 * The bounce agent WRITES these links (it inserts the replacement and sets
 * replaced_by_cheque_id); this view only reads them, so it stands ready before
 * that flow exists and simply shows a single cheque until a chain is built.
 */
export const ReplacementChain = async ({
  chain,
  currentId,
  locale,
}: {
  chain: ChainLink[]
  currentId: string
  locale: Locale
}) => {
  const t = await getTranslations("property.cheques")
  if (chain.length < 2) return null

  return (
    <ol className="flex flex-col gap-0">
      {chain.map((link, i) => {
        const isCurrent = link.id === currentId
        const last = i === chain.length - 1
        return (
          <li key={link.id} className="flex flex-col gap-0">
            <div
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2",
                isCurrent ? "border-border bg-accent/60" : "border-border/70"
              )}
            >
              {isCurrent ? (
                <span className="numeric text-sm font-medium">{link.cheque_number}</span>
              ) : (
                <Link
                  href={`/cheques/${link.id}`}
                  className="numeric text-sm font-medium text-brand-ink hover:underline"
                >
                  {link.cheque_number}
                </Link>
              )}
              <ChequeStatusBadge status={link.status} label={t(`status.${link.status}`)} />
              <span className="numeric text-xs text-muted-foreground">
                {formatDate(link.due_date, locale)}
              </span>
              <span className="numeric ms-auto text-sm">
                {formatMoney(link.amount_baisa, locale)}
              </span>
            </div>
            {!last && (
              <div className="flex h-5 items-center ps-3">
                <ArrowDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
