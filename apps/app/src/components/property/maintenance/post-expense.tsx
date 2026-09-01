"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { ReceiptTextIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { postToOwnerExpense } from "./actions"

/**
 * Manager step (§8.8): post a maintenance cost billed to the owner as a building
 * expense, so it reaches the owner statement share-adjusted. Idempotent in the
 * action — a second click finds the existing expense and says so rather than
 * charging twice.
 */
export const PostExpense = ({ id }: { id: string }) => {
  const t = useTranslations("property.maintenance.expense")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onPost = () =>
    start(async () => {
      const result = await postToOwnerExpense(id)
      if (result.ok) {
        toast.success(t("posted"))
        router.refresh()
        return
      }
      if (result.message === "already") {
        toast.info(t("already"))
        router.refresh()
        return
      }
      toast.error(t(`errors.${result.message ?? "server"}`))
    })

  return (
    <Button type="button" variant="outline" onClick={onPost} disabled={pending}>
      <ReceiptTextIcon aria-hidden />
      {pending ? t("posting") : t("post")}
    </Button>
  )
}
