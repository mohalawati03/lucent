import Image from "next/image"
import { getTranslations } from "next-intl/server"
import { ImageIcon } from "lucide-react"

import {
  THUMB_RENDER_HEIGHT,
  THUMB_RENDER_WIDTH,
} from "@/lib/storage/limits"
import { signChequeImage, signChequeThumb } from "@/lib/storage/cheque-images"

/**
 * The read side of cheque images, for list rows and the cheque detail (§8.2,
 * §13). A server component: it mints a short-lived signed URL for the stored key
 * at render time (§15) and hands it to next/image with explicit dimensions, so
 * the small thumbnail is what a list ships and the full image loads only when
 * opened. `unoptimized` is set deliberately — the images are already compressed
 * client-side and the signed URL is per-view, so the Next optimizer would add a
 * caching layer over a short-lived URL for no size win, and it keeps the Supabase
 * host out of next.config's remotePatterns.
 *
 * For a LIST, prefer minting all thumbs in one round trip with
 * lib/storage/cheque-images.signChequeThumbs and passing each row its `url` here,
 * rather than letting every row sign on its own (§13, no N+1).
 */

// Intrinsic dimensions for the full view. The stored full image is bounded to
// 1600px on its long edge; a 3:2 box is a safe declared aspect and object-contain
// keeps any real ratio inside it without distortion or layout shift (§13).
const FULL_RENDER_WIDTH = 1600
const FULL_RENDER_HEIGHT = 1000

const Placeholder = async () => {
  const t = await getTranslations("property.cheques.image")
  return (
    <span
      className="inline-flex items-center justify-center rounded border border-border bg-muted text-muted-foreground"
      style={{ inlineSize: THUMB_RENDER_WIDTH, blockSize: THUMB_RENDER_HEIGHT }}
      aria-label={t("empty")}
      title={t("empty")}
    >
      <ImageIcon aria-hidden className="size-4" />
    </span>
  )
}

/**
 * A cheque's list thumbnail. Pass either a pre-signed `url` (from a batched
 * signCheque Thumbs call) or the stored `imageKey` to sign here. With neither, a
 * quiet placeholder box keeps the column aligned.
 */
export const ChequeImageThumb = async ({
  imageKey = null,
  url = null,
  chequeNumber,
}: {
  imageKey?: string | null
  url?: string | null
  chequeNumber?: string
}) => {
  const src = url ?? (imageKey ? await signChequeThumb(imageKey) : null)
  if (!src) return <Placeholder />

  const t = await getTranslations("property.cheques.image")
  return (
    <Image
      src={src}
      alt={t("thumbAlt", { number: chequeNumber ?? "" })}
      width={THUMB_RENDER_WIDTH}
      height={THUMB_RENDER_HEIGHT}
      unoptimized
      className="rounded border border-border object-cover"
      style={{ blockSize: THUMB_RENDER_HEIGHT, inlineSize: "auto" }}
    />
  )
}

/**
 * The full image for the cheque detail. Mints a signed URL for the full key and
 * renders it bounded to its container; returns null when no image is on file so
 * the caller can show its own empty state.
 */
export const ChequeImageFull = async ({
  imageKey,
  chequeNumber,
}: {
  imageKey: string | null | undefined
  chequeNumber?: string
}) => {
  if (!imageKey) return null
  const src = await signChequeImage(imageKey)
  if (!src) return null

  const t = await getTranslations("property.cheques.image")
  return (
    <Image
      src={src}
      alt={t("thumbAlt", { number: chequeNumber ?? "" })}
      width={FULL_RENDER_WIDTH}
      height={FULL_RENDER_HEIGHT}
      unoptimized
      className="h-auto w-full max-w-full rounded-md border border-border object-contain"
    />
  )
}
