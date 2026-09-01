"use client"

import { useTransition } from "react"
import { ArchiveIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { downloadXlsx } from "@/components/property/download"
import { exportArchive } from "@/lib/export/actions"

/**
 * The full-account archive (§8.10), one workbook with every list entity. It is
 * the cancellation policy: always available to a manager, including in read-only
 * mode, so the office can walk away with all of its data at any time.
 */
export const ArchiveCard = () => {
  const t = useTranslations("property.export")
  const [pending, startTransition] = useTransition()

  const run = () =>
    startTransition(async () => {
      try {
        const file = await exportArchive()
        downloadXlsx(file.fileName, file.base64)
        toast.success(t("archiveReady"))
      } catch {
        toast.error(t("failed"))
      }
    })

  return (
    /* The card surface with its border-less lift is the Card's own default
       dress — white plane on the warm canvas, no edge. What changed for note
       64 is INSIDE it: the action used to be a small porcelain pill on the
       white card (surface-on-same-surface, the invisibility the founder
       flagged), and it is the one thing this card exists for — so it now
       wears the brand-filled primary dress every page's main action wears,
       centred with its title so the block reads as one offer. */
    <Card>
      <CardHeader className="justify-items-center text-center">
        <CardTitle>{t("archiveTitle")}</CardTitle>
        <CardDescription className="max-w-prose">
          {t("archiveBody")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex justify-center">
        <Button variant="primary" onClick={run} disabled={pending}>
          <ArchiveIcon aria-hidden />
          {pending ? t("preparing") : t("archiveButton")}
        </Button>
      </CardContent>
    </Card>
  )
}
