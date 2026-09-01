"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { useTranslations } from "next-intl"
import {
  BanIcon,
  CircleCheckIcon,
  LandmarkIcon,
  MoreHorizontalIcon,
  SquareArrowOutUpRightIcon,
  UndoIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown"
import {
  cancelCheque,
  markCleared,
  markDeposited,
  markReturned,
  restoreCheques,
} from "@/lib/cheques/actions"
import type { BulkResult, ChequeStatus } from "@/lib/cheques/schema"

/**
 * THE ROW MENU on the cheque register: the same single-cheque transitions the
 * record page has carried since step 4 (`bulk/status-actions.tsx`), reachable
 * from the row a person is already looking at.
 *
 * It is the SAME server actions, the same lifecycle gates and the same
 * undo-not-confirm toast — one round trip through public.transition_cheques,
 * then a toast that states what happened and holds Undo open for ten seconds,
 * restoring the cheque to the exact status it held before. Nothing here is a new
 * capability: the bulk pill already performs these three on a selection, and the
 * record page already performs all of them on one cheque. This is that same
 * capability at the granularity the register is actually read at.
 *
 * WHAT IS NOT HERE, deliberately: the BOUNCE. Recording a bounce needs a reason
 * and, usually, the replacement cheque's number, date and amount — a form, not a
 * menu item — so it stays the modal it already is on the cheque's own page, and
 * "Open cheque" is the first item in this menu.
 *
 * Keyboard-reachable by construction: the trigger is a real button in the row's
 * natural tab order (TableActionsCell keeps it in the layout and in the
 * accessibility tree even while it is visually quiet), and the menu is the app's
 * Radix dropdown, so Enter opens it and the arrow keys walk it.
 */
export const ChequeRowActions = ({
  id,
  number,
  status,
}: {
  id: string
  number: string
  status: string
}) => {
  const t = useTranslations("property.cheques")
  const tActions = useTranslations("property.cheques.actions")
  const router = useRouter()
  const [pending, start] = useTransition()

  const undo = (from: ChequeStatus) =>
    start(async () => {
      const result = await restoreCheques([{ id, status: from }])
      if (result.ok) {
        router.refresh()
        toast.success(tActions("restored"))
      } else {
        toast.error(tActions("failed"))
      }
    })

  const run = (action: (id: string) => Promise<BulkResult>, doneKey: string) =>
    start(async () => {
      const result = await action(id)

      if (!result.ok) {
        toast.error(
          result.message === "readOnly" ? tActions("readOnly") : tActions("failed")
        )
        return
      }
      const row = result.rows[0]
      if (row?.outcome !== "updated") {
        router.refresh()
        toast.warning(tActions("notEligible"))
        return
      }
      router.refresh()
      toast.success(tActions(doneKey), {
        // Undo is the safety net that replaces a confirm dialog (§8.16), so give
        // it more than Sonner's 4s default to reach the mouse.
        duration: 10_000,
        action: {
          label: tActions("undo"),
          onClick: () => undo((row.from_status ?? "pending") as ChequeStatus),
        },
      })
    })

  const isPending = status === "pending"
  const isDeposited = status === "deposited"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("rowActionsFor", { number })}
          title={t("rowActions")}
        >
          <MoreHorizontalIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {/* router.push, not a <Link> child: DropdownMenuItem renders its own
            label wrapper, so Slot cannot take an anchor here (the menu
            primitive's own note). */}
        <DropdownMenuItem
          icon={<SquareArrowOutUpRightIcon aria-hidden />}
          onSelect={() => router.push("/cheques/" + id)}
        >
          {t("open")}
        </DropdownMenuItem>

        {(isPending || isDeposited) && <DropdownMenuSeparator />}

        {isPending && (
          <DropdownMenuItem
            icon={<LandmarkIcon aria-hidden />}
            disabled={pending}
            onSelect={() => run(markDeposited, "depositedToast")}
          >
            {tActions("deposit")}
          </DropdownMenuItem>
        )}
        {isDeposited && (
          <DropdownMenuItem
            icon={<CircleCheckIcon aria-hidden />}
            disabled={pending}
            onSelect={() => run(markCleared, "clearedToast")}
          >
            {tActions("clear")}
          </DropdownMenuItem>
        )}
        {(isPending || isDeposited) && (
          <DropdownMenuItem
            icon={<UndoIcon aria-hidden />}
            disabled={pending}
            onSelect={() => run(markReturned, "returnedToast")}
          >
            {tActions("markReturned")}
          </DropdownMenuItem>
        )}
        {isPending && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              icon={<BanIcon aria-hidden />}
              disabled={pending}
              onSelect={() => run(cancelCheque, "cancelledToast")}
            >
              {tActions("cancel")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
