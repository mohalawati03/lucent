"use client"

import { useTranslations } from "next-intl"

import { DeleteWithUndo } from "@/components/property/delete-with-undo"

import { restoreVoidedPayment, voidPayment } from "./actions"

/**
 * Void a recorded payment behind an Undo toast (§8.16, §7). Manager+ only: the
 * payments update policy is manager-only, so the button exists in the tree only
 * where the policy would accept it. Voiding reverses the payment's application to
 * the charge; Undo re-applies it, both handled by the engine.
 */
export const VoidPayment = ({
  id,
  redirectTo,
}: {
  id: string
  redirectTo: string
}) => {
  const t = useTranslations("property.payments")
  return (
    <DeleteWithUndo
      id={id}
      remove={voidPayment}
      restore={restoreVoidedPayment}
      redirectTo={redirectTo}
      labels={{
        delete: t("void"),
        deleted: t("voidedToast"),
        restored: t("restoredToast"),
        undo: t("undo"),
        failed: t("voidFailed"),
      }}
    />
  )
}
