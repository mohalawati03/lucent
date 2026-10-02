"use client"

import { useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CopyIcon, EyeIcon, EyeOffIcon, MessageCircleIcon, PencilIcon, XCircleIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { setListingPublished, withdrawListing } from "./actions"

/**
 * The listing's own actions: put it on the public site or take it off, share
 * the public link (copy, or straight into WhatsApp with its preview), edit, and
 * withdraw it from sale. Only the agent or a manager reaches the ones that
 * change it; the database says so too.
 */
export const ListingBar = ({
  listingId,
  publicUrl,
  shareText,
  published,
  open,
  canEdit,
}: {
  listingId: string
  publicUrl: string
  shareText: string
  published: boolean
  open: boolean
  canEdit: boolean
}) => {
  const t = useTranslations("sales.listing")
  const router = useRouter()
  const [pending, start] = useTransition()

  const run = (act: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const result = await act()
      if (result.ok) {
        toast.success(done)
        router.refresh()
      } else toast.error(result.error === "notYours" ? t("notYours") : t("failed"))
    })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      toast.success(t("linkCopied"))
    } catch {
      toast.error(t("failed"))
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {published && open && (
        <>
          <Button type="button" variant="outline" size="sm" onClick={copy}>
            <CopyIcon aria-hidden />
            {t("copyLink")}
          </Button>
          <Button asChild variant="outline" size="sm">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${shareText}\n${publicUrl}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircleIcon aria-hidden />
              {t("shareWhatsApp")}
            </a>
          </Button>
        </>
      )}
      {canEdit && open && (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(() => setListingPublished(listingId, !published), published ? t("unpublished") : t("publishedToast"))
            }
          >
            {published ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
            {published ? t("unpublish") : t("publish")}
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/sales/${listingId}/edit`}>
              <PencilIcon aria-hidden />
              {t("edit")}
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              if (window.confirm(t("confirmWithdraw"))) run(() => withdrawListing(listingId), t("withdrawn"))
            }}
          >
            <XCircleIcon aria-hidden />
            {t("withdraw")}
          </Button>
        </>
      )}
    </div>
  )
}
