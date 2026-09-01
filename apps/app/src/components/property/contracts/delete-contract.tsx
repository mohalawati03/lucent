"use client"

import { useTranslations } from "next-intl"

import { DeleteWithUndo } from "@/components/property/delete-with-undo"

import { restoreContract, softDeleteContract } from "./actions"

/** Soft delete behind an Undo toast (§8.16, §7). Manager and up only. */
export const DeleteContract = ({
  id,
  redirectTo,
  asMenuItem = false,
}: {
  id: string
  redirectTo: string
  /** Render as a row in the record page actions menu rather than a button. */
  asMenuItem?: boolean
}) => {
  const t = useTranslations("property.contracts")
  return (
    <DeleteWithUndo
      id={id}
      remove={softDeleteContract}
      restore={restoreContract}
      redirectTo={redirectTo}
      asMenuItem={asMenuItem}
      labels={{
        delete: t("delete"),
        deleted: t("deletedToast"),
        restored: t("restoredToast"),
        undo: t("undo"),
        failed: t("deleteFailed"),
      }}
    />
  )
}
