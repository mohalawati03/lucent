"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CameraIcon, ImageIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { MAX_SOURCE_BYTES } from "@/lib/storage/limits"

import { compressChequeImage } from "./compress"
import {
  removeChequeImage,
  uploadChequeImage,
  type ChequeImageState,
} from "./actions"

/**
 * Cheque image capture (§8.2): "phone camera capture, not just file upload. The
 * manager is holding the cheque." Two triggers share one handler — a camera
 * input (capture="environment", which opens the rear camera on a phone and is
 * ignored on a desktop, so the manager at a desk simply uses Upload) and a file
 * input. The picked image is compressed to two JPEG variants on the client
 * before anything is sent (compress.ts strips EXIF in the same step), then the
 * server action re-validates and stores them. The preview updates optimistically
 * from the just-encoded full blob.
 *
 * This is a manager+ control: it is only rendered on the manager-gated cheque
 * surface, and both server actions re-check the role, so the storage RLS is the
 * real gate and this component only the affordance.
 */
export const ChequeImageCapture = ({
  chequeId,
  initialUrl = null,
}: {
  chequeId: string
  /** A signed thumbnail URL for an image already on file, or null. */
  initialUrl?: string | null
}) => {
  const t = useTranslations("property.cheques.image")
  const router = useRouter()
  const [pending, start] = useTransition()

  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // The preview is either the server's signed URL or a local object URL from the
  // freshly compressed blob. Local object URLs are revoked when they are replaced
  // and on unmount, so a session of re-shoots does not leak them.
  const [preview, setPreview] = useState<string | null>(initialUrl)
  const objectUrl = useRef<string | null>(null)

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    },
    []
  )

  const setLocalPreview = (blob: Blob) => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    const url = URL.createObjectURL(blob)
    objectUrl.current = url
    setPreview(url)
  }

  const errorFor = (message: ChequeImageState["message"]): string =>
    t(`errors.${message ?? "server"}`)

  const onPick = (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_SOURCE_BYTES) {
      toast.error(t("sourceTooLarge"))
      return
    }
    start(async () => {
      try {
        const { full, thumb } = await compressChequeImage(file)
        const fd = new FormData()
        fd.append("full", full, "full.jpg")
        fd.append("thumb", thumb, "thumb.jpg")
        const result = await uploadChequeImage(chequeId, { ok: false }, fd)
        if (!result.ok) {
          toast.error(errorFor(result.message))
          return
        }
        setLocalPreview(full)
        toast.success(t("saved"))
        router.refresh()
      } catch {
        toast.error(t("errors.server"))
      }
    })
  }

  const onRemove = () =>
    start(async () => {
      const result = await removeChequeImage(chequeId)
      if (!result.ok) {
        toast.error(errorFor(result.message))
        return
      }
      if (objectUrl.current) {
        URL.revokeObjectURL(objectUrl.current)
        objectUrl.current = null
      }
      setPreview(null)
      toast.success(t("removed"))
      router.refresh()
    })

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files?.[0])
          e.target.value = ""
        }}
      />

      <div className="flex items-center justify-center overflow-hidden rounded-md border border-border bg-muted aspect-[8/5]">
        {preview ? (
          // A local object URL or a short-lived signed URL; next/image is used
          // for the persisted list thumbnail (cheque-image.tsx), while this
          // interactive preview stays a plain img so a blob src just works.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt={t("title")}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center gap-1 p-4 text-center text-muted-foreground">
            <ImageIcon aria-hidden className="size-6" />
            <span className="text-xs">{t("empty")}</span>
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">{t("hint")}</p>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => cameraRef.current?.click()}
          disabled={pending}
        >
          <CameraIcon aria-hidden />
          {t("camera")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileRef.current?.click()}
          disabled={pending}
        >
          <UploadIcon aria-hidden />
          {preview ? t("replace") : t("upload")}
        </Button>
        {preview ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={onRemove}
            disabled={pending}
          >
            <Trash2Icon aria-hidden />
            {t("remove")}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
