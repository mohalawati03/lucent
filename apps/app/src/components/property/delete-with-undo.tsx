"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown"
import { undoToast } from "@/lib/undo-toast"

type Result = { ok: boolean }

/**
 * Delete-not-confirm (§8.16): the row soft-deletes at once and a toast offers
 * Undo for a few seconds, rather than an "are you sure?" that the confident user
 * resents and the nervous one clicks through anyway. Both halves are manager+
 * server actions passed in from the page, so the row-level policy is the real
 * gate and this button only exists in the tree when the caller may see it.
 *
 * `asMenuItem` renders the SAME action as a row inside a record page's actions
 * menu (§6.2: the one or two daily actions in the header, everything else
 * behind one glyph). Nothing about the behaviour moves — it is still one click,
 * still no confirm, still the ten-second undo — only the shape it wears. The
 * default is the button, so the call sites that predate the record redesign
 * (the payments register's Void) are untouched.
 */
export const DeleteWithUndo = ({
  id,
  remove,
  restore,
  redirectTo,
  labels,
  asMenuItem = false,
}: {
  id: string
  remove: (id: string) => Promise<Result>
  restore: (id: string) => Promise<Result>
  redirectTo: string
  labels: {
    delete: string
    deleted: string
    restored: string
    undo: string
    failed: string
  }
  asMenuItem?: boolean
}) => {
  const router = useRouter()
  const [pending, start] = useTransition()

  const onUndo = () =>
    start(async () => {
      const result = await restore(id)
      if (result.ok) {
        toast.success(labels.restored)
        router.refresh()
      } else {
        toast.error(labels.failed)
      }
    })

  const onDelete = () =>
    start(async () => {
      const result = await remove(id)
      if (!result.ok) {
        toast.error(labels.failed)
        return
      }
      router.push(redirectTo)
      router.refresh()
      // Undo replaces the confirm dialog (§8.16), through the shared helper so
      // every reversible action across the workspace offers the same 10s window.
      undoToast({ message: labels.deleted, undoLabel: labels.undo, onUndo })
    })

  if (asMenuItem) {
    return (
      <DropdownMenuItem
        variant="destructive"
        disabled={pending}
        icon={<Trash2Icon aria-hidden />}
        /* preventDefault holds the menu open while the action is in flight, so
           the transition finishes on a mounted tree; the redirect that follows
           takes the whole page away anyway. */
        onSelect={(event) => {
          event.preventDefault()
          onDelete()
        }}
      >
        {labels.delete}
      </DropdownMenuItem>
    )
  }

  return (
    <Button variant="destructive" size="sm" onClick={onDelete} disabled={pending}>
      <Trash2Icon aria-hidden />
      {labels.delete}
    </Button>
  )
}
