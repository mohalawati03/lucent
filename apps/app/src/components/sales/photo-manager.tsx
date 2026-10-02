"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { ImagePlusIcon, StarIcon, Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { compressMaintenancePhoto } from "@/components/portal/tenant/maintenance/compress"
import { Button } from "@/components/ui/button"
import { MAX_UNIT_PHOTOS } from "@/lib/sales/photos"
import { cn } from "@/lib/utils"

import { deleteUnitPhoto, makeCoverPhoto, uploadUnitPhotos } from "./actions"

export type ManagedPhoto = { id: string; url: string }

/**
 * A property's photos (0059). The first is the cover the listings site and a
 * WhatsApp preview show. Each picked file is re-encoded in the browser to a
 * plain JPEG — no EXIF, no GPS leaves the phone — before it is sent.
 */
export const PhotoManager = ({
  unitId,
  photos,
  canEdit,
}: {
  unitId: string
  photos: ManagedPhoto[]
  canEdit: boolean
}) => {
  const t = useTranslations("sales.photos")
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [pending, start] = useTransition()

  const onPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    try {
      const fd = new FormData()
      for (const file of Array.from(files).slice(0, MAX_UNIT_PHOTOS)) {
        try {
          fd.append("photo", await compressMaintenancePhoto(file), "photo.jpg")
        } catch {
          // a file the browser cannot decode is skipped; the count below says so
        }
      }
      const result = await uploadUnitPhotos(unitId, fd)
      if (result.ok) toast.success(t("added", { n: result.data.added }))
      else toast.error(result.error === "notYours" ? t("notYours") : t("failed"))
      router.refresh()
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ""
    }
  }

  const act = (run: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const result = await run()
      if (result.ok) toast.success(done)
      else toast.error(result.error === "notYours" ? t("notYours") : t("failed"))
      router.refresh()
    })

  return (
    <div className="flex flex-col gap-3">
      {photos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo, index) => (
            <li key={photo.id} className="group relative overflow-hidden rounded-xl bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL, sized by CSS */}
              <img src={photo.url} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
              {index === 0 && (
                <span className="absolute start-2 top-2 rounded-full bg-background/85 px-2 py-0.5 text-xs font-medium">
                  {t("cover")}
                </span>
              )}
              {canEdit && (
                <div className="absolute inset-x-2 bottom-2 flex justify-end gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                  {index > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="bg-background/90"
                      disabled={pending}
                      onClick={() => act(() => makeCoverPhoto(unitId, photo.id), t("coverSet"))}
                    >
                      <StarIcon aria-hidden />
                      <span className="sr-only sm:not-sr-only">{t("makeCover")}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="bg-background/90"
                    disabled={pending}
                    onClick={() => act(() => deleteUnitPhoto(photo.id), t("removed"))}
                    aria-label={t("remove")}
                  >
                    <Trash2Icon aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && photos.length < MAX_UNIT_PHOTOS && (
        <div>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            id={`photos-${unitId}`}
            onChange={(e) => onPick(e.target.files)}
          />
          <Button type="button" variant="outline" disabled={busy} loading={busy} onClick={() => input.current?.click()}>
            <ImagePlusIcon aria-hidden />
            {t("add")}
          </Button>
          <p className={cn("mt-1 text-xs text-muted-foreground")}>{t("hint", { max: MAX_UNIT_PHOTOS })}</p>
        </div>
      )}
    </div>
  )
}
