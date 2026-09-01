"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { PlayIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { activateContract } from "./actions"

/**
 * A draft contract carries its terms but no schedule (seed leases.ts). This
 * generates its rent ledger and moves it to active (§8.3), the one step that
 * turns a saved draft into a live tenancy. The row refreshes into its active
 * shape the moment the ledger lands.
 */
export const ActivateContract = ({ id }: { id: string }) => {
  const t = useTranslations("property.contracts")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onActivate = () =>
    start(async () => {
      const result = await activateContract(id)
      if (result.ok) {
        toast.success(t("activatedToast"))
        router.refresh()
      } else {
        toast.error(t("activateFailed"))
      }
    })

  return (
    <Button type="button" onClick={onActivate} disabled={pending}>
      <PlayIcon aria-hidden />
      {t("activate")}
    </Button>
  )
}
