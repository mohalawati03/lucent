"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { useTranslations } from "next-intl"
import { BanIcon, LandmarkIcon, UndoIcon } from "lucide-react"
import { toast } from "sonner"

import { BulkAction } from "@/components/shared/bulk-pill"
import {
  useChequeSelection,
  type SelectableCheque,
} from "@/components/property/cheques/list/selection-context"
import {
  bulkCancel,
  bulkDeposit,
  bulkMarkReturned,
  restoreCheques,
} from "@/lib/cheques/actions"
import type { BulkResult, ChequeStatus, RestoreItem } from "@/lib/cheques/schema"

type ActionDef = {
  key: "deposit" | "returned" | "cancel"
  run: (ids: string[]) => Promise<BulkResult>
  labelKey: string
  doneKey: string
  reasonKey: string
  /** The states this action can act on; a selection with none is disabled. */
  eligibleFrom: ChequeStatus[]
  Icon: typeof LandmarkIcon
  /* Measured against the pill's fixed dark surface, not the page palette
     (see shared/bulk-pill.tsx): "primary" is the one affirmative action,
     "destructive" the one that takes money out of the pipeline. */
  tone: "primary" | "default" | "destructive"
}

const ACTIONS: ActionDef[] = [
  {
    key: "deposit",
    run: bulkDeposit,
    labelKey: "deposit",
    doneKey: "depositedDone",
    reasonKey: "notDepositable",
    eligibleFrom: ["pending"],
    Icon: LandmarkIcon,
    tone: "primary",
  },
  {
    key: "returned",
    run: bulkMarkReturned,
    labelKey: "markReturned",
    doneKey: "returnedDone",
    reasonKey: "notReturnable",
    eligibleFrom: ["pending", "deposited"],
    Icon: UndoIcon,
    tone: "default",
  },
  {
    key: "cancel",
    run: bulkCancel,
    labelKey: "cancel",
    doneKey: "cancelledDone",
    reasonKey: "notCancellable",
    eligibleFrom: ["pending"],
    Icon: BanIcon,
    tone: "destructive",
  },
]

/**
 * The bulk-actions toolbar (§8.2 "select 20 cheques and mark all deposited";
 * §8.16 "bulk actions everywhere", "undo not confirm", "optimistic UI"). It
 * mounts in the list's selection bar and reads the SAME selection store the
 * checkboxes write to (the list agent's context), so it is the store's consumer,
 * not the owner of the list.
 *
 * Each action is ONE round trip through public.transition_cheques (§13 budget:
 * 50 cheques inside 800ms). It clears the selection at once so the batch feels
 * instant, then the server answers with a per cheque breakdown and the toast
 * states how many landed and, when some were in the wrong state, how many were
 * skipped and why, never silently mangling them. The toast carries Undo for ten
 * seconds for the cheques that actually moved, each restored to its prior status,
 * instead of a confirm dialog. A failed round trip puts the selection back.
 */
export const ChequeBulkToolbar = () => {
  const t = useTranslations("property.cheques.bulk")
  const router = useRouter()
  const { selected, count, clear, toggleAll } = useChequeSelection()
  const [pending, start] = useTransition()

  if (count === 0) return null

  const items = [...selected.values()]

  const onUndo = (restoreItems: RestoreItem[]) =>
    start(async () => {
      const result = await restoreCheques(restoreItems)
      if (result.ok) {
        router.refresh()
        toast.success(t("restored"))
      } else {
        toast.error(t("failed"))
      }
    })

  const run = (def: ActionDef) => {
    const picked: SelectableCheque[] = items
    const ids = picked.map((c) => c.id)
    if (ids.length === 0) return

    // Optimistic: drop the selection immediately so the batch feels instant. The
    // rows reconcile to the server's truth on refresh below (§8.16, §13).
    clear()

    start(async () => {
      const result = await def.run(ids)

      if (!result.ok) {
        toggleAll(picked) // hand the selection back so the office can retry
        toast.error(result.message === "readOnly" ? t("readOnly") : t("failed"))
        return
      }

      const updated = result.rows.filter((r) => r.outcome === "updated")
      const skipped = result.rows.filter((r) => r.outcome === "skipped")
      const notFound = result.rows.filter((r) => r.outcome === "not_found")

      router.refresh()

      if (updated.length > 0) {
        const restoreItems: RestoreItem[] = updated.map((r) => ({
          id: r.id,
          status: (r.from_status ?? "pending") as ChequeStatus,
        }))
        toast.success(t(def.doneKey, { count: updated.length }), {
          // Undo replaces the confirm dialog (§8.16), so the window has to be long
          // enough for a real user to reach for the mouse. Sonner's default is 4s;
          // this toast is documented as carrying Undo for ten seconds, so pin it.
          duration: 10_000,
          description:
            skipped.length > 0
              ? `${t("skipped", { count: skipped.length })}: ${t(def.reasonKey)}`
              : undefined,
          action: { label: t("undo"), onClick: () => onUndo(restoreItems) },
        })
        return
      }

      // Nothing moved: say why rather than a hollow success.
      if (skipped.length > 0) toast.warning(t(def.reasonKey))
      else if (notFound.length > 0) toast.warning(t("gone"))
    })
  }

  return (
    <>
      {ACTIONS.map((def) => {
        const eligible = items.some((c) =>
          def.eligibleFrom.includes(c.status as ChequeStatus)
        )
        return (
          <BulkAction
            key={def.key}
            tone={def.tone}
            disabled={pending || !eligible}
            onClick={() => run(def)}
          >
            <def.Icon aria-hidden />
            {t(def.labelKey)}
          </BulkAction>
        )
      })}
    </>
  )
}
