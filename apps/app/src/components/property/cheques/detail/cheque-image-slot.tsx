import { getTranslations } from "next-intl/server"
import { ImageIcon } from "lucide-react"

import { ChequeImageCapture } from "@/components/property/cheques/image/cheque-image-capture"
import { ChequeImageFull } from "@/components/property/cheques/image/cheque-image"
import { signChequeImage } from "@/lib/storage/cheque-images"

/**
 * The cheque image card on the detail view (§8.2, §15). This is the wiring point
 * for the capture pipeline:
 *
 *   - A manager who can write (the cheque surface is manager+ after 0011, and the
 *     org is not read-only) gets the full capture control — phone camera capture
 *     AND file upload, client-side compression, EXIF strip, storing to
 *     cheques.image_url through the server action. It is seeded with a SHORT-LIVED
 *     SIGNED URL for any image already on file (§15), so the manager sees the
 *     stored cheque full-res and can replace or remove it.
 *   - A read-only viewer sees the stored image full-res through next/image (§13),
 *     minted from the same signed URL, or the empty state when none is on file.
 *
 * The bucket is private: nothing here ever builds a public URL. The key on
 * cheques.image_url is an object path; the browser only ever receives a signed
 * URL that expires (SIGNED_URL_TTL_SECONDS).
 */
export const ChequeImageSlot = async ({
  chequeId,
  imageKey,
  chequeNumber,
  canWrite,
}: {
  chequeId: string
  imageKey: string | null
  chequeNumber?: string
  canWrite: boolean
}) => {
  const t = await getTranslations("property.cheques")
  const signedUrl = imageKey ? await signChequeImage(imageKey) : null

  if (canWrite) {
    return (
      <ChequeImageCapture chequeId={chequeId} initialUrl={signedUrl} />
    )
  }

  if (imageKey) {
    return <ChequeImageFull imageKey={imageKey} chequeNumber={chequeNumber} />
  }

  return (
    <div className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center">
      <ImageIcon className="size-6 text-muted-foreground" aria-hidden />
      <p className="text-sm text-muted-foreground">{t("detail.noImage")}</p>
    </div>
  )
}
