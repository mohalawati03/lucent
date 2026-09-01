"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CameraIcon, ImagePlusIcon, Loader2Icon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Textarea } from "@/components/ui/textarea"
import { MAX_MAINTENANCE_PHOTOS, MAX_SOURCE_BYTES } from "@/lib/storage/limits"

import { compressMaintenancePhoto } from "./compress"
import { submitMaintenanceRequest, type SubmitState } from "./actions"

type Picked = { blob: Blob; url: string }

const PRIORITIES = ["low", "normal", "urgent"] as const
type Priority = (typeof PRIORITIES)[number]

/**
 * The report-a-fault form (§10), mobile-first (§8.15): one column, full-width
 * controls, large tap targets, built for a phone held one-handed in the flat
 * where the fault is. Photos are compressed and EXIF-stripped on the client
 * (compress.ts) before anything is sent; the server action re-validates and
 * stores them, and writes the request under the tenant's own RLS.
 *
 * The unit is not chosen here — a request is raised against the tenant's current
 * unit, resolved server-side from the session (§15), so the form only carries
 * what §10 lets a tenant say: what is wrong, how urgent, and a picture.
 */
export const MaintenanceForm = ({ unitLabel }: { unitLabel: string }) => {
  const t = useTranslations("portal.tenant.maintenance")
  const router = useRouter()
  const [pending, start] = useTransition()

  const [priority, setPriority] = useState<Priority>("normal")
  const [photos, setPhotos] = useState<Picked[]>([])
  const formRef = useRef<HTMLFormElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // Object URLs are revoked on unmount so a session of picking and removing does
  // not leak them.
  useEffect(
    () => () => {
      for (const p of photos) URL.revokeObjectURL(p.url)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const messageFor = (m: SubmitState["message"]): string => t(`errors.${m ?? "server"}`)

  const onPick = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const room = MAX_MAINTENANCE_PHOTOS - photos.length
    if (room <= 0) {
      toast.error(t("photoMax", { count: MAX_MAINTENANCE_PHOTOS }))
      return
    }
    const chosen = Array.from(files).slice(0, room)
    start(async () => {
      const added: Picked[] = []
      for (const file of chosen) {
        if (file.size > MAX_SOURCE_BYTES) {
          toast.error(t("photoTooLarge"))
          continue
        }
        try {
          const blob = await compressMaintenancePhoto(file)
          added.push({ blob, url: URL.createObjectURL(blob) })
        } catch {
          toast.error(t("photoFailed"))
        }
      }
      if (added.length > 0) setPhotos((prev) => [...prev, ...added])
    })
  }

  const removePhoto = (index: number) =>
    setPhotos((prev) => {
      const next = [...prev]
      const [gone] = next.splice(index, 1)
      if (gone) URL.revokeObjectURL(gone.url)
      return next
    })

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    data.set("priority", priority)
    // FormData from the form carries no files (photos live in state), so append
    // the compressed blobs by hand.
    for (let i = 0; i < photos.length; i++) {
      data.append("photo", photos[i].blob, `photo-${i}.jpg`)
    }

    start(async () => {
      const result = await submitMaintenanceRequest({ ok: false }, data)
      if (!result.ok) {
        toast.error(messageFor(result.message))
        return
      }
      toast.success(t("submitted"))
      form.reset()
      setPriority("normal")
      for (const p of photos) URL.revokeObjectURL(p.url)
      setPhotos([])
      router.refresh()
    })
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-5">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ""
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ""
        }}
      />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="title">{t("titleLabel")}</Label>
        <Input
          id="title"
          name="title"
          inputSize="xl"
          required
          maxLength={200}
          autoComplete="off"
          placeholder={t("titlePlaceholder")}
        />
        <p className="text-xs text-muted-foreground">
          {t("unitLine", { unit: unitLabel })}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="description">{t("descriptionLabel")}</Label>
        {/* ui/textarea, not a hand-rolled <textarea> — the same one-off the
            priority Segmented below already ended (founder note 77). The string
            this replaced wore `border-input`: the heavy blue-ish field edge
            note 32b retired from every field in the product, which left the
            portal's one multi-line field drawing a line no staff field draws
            any more. The primitive also brings what the copy never had — the
            resize-y rule, the aria-invalid grammar with its end-side icon, and
            `pointer-fine:md:text-sm` rather than `sm:text-sm`, which is what
            holds a phone at the 16px iOS needs to not zoom the form on focus.
            Staff's own fault form writes this exact line. */}
        <Textarea
          id="description"
          name="description"
          rows={4}
          maxLength={2000}
          placeholder={t("descriptionPlaceholder")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("priorityLabel")}</span>
        {/* Three exclusive choices, all visible: the Segmented primitive, so
            the chosen priority is the same ink pill every view switch in the
            product states its choice with — not a hand-rolled bordered box
            (the one-off the control skin exists to end, founder note 77).
            type="button": choosing a priority must never submit the fault. */}
        <Segmented aria-label={t("priorityLabel")} className="flex w-full">
          {PRIORITIES.map((p) => (
            <SegmentedItem
              key={p}
              type="button"
              aria-pressed={priority === p}
              onClick={() => setPriority(p)}
            >
              {t(`priority.${p}`)}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t("photosLabel")}</span>
        {photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map((p, i) => (
              <li key={p.url} className="relative aspect-square overflow-hidden rounded-md bg-muted">
                {/* Local object URL: a plain img so a blob src just works. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  aria-label={t("photoRemove")}
                  className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-background/85 text-foreground pointer-coarse:size-10"
                >
                  <XIcon className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {photos.length < MAX_MAINTENANCE_PHOTOS && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => cameraRef.current?.click()} disabled={pending}>
              <CameraIcon aria-hidden />
              {t("photoCamera")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={pending}>
              <ImagePlusIcon aria-hidden />
              {t("photoUpload")}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t("photoHint", { count: MAX_MAINTENANCE_PHOTOS })}</p>
      </div>

      <Button type="submit" size="xl" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" aria-hidden />}
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  )
}
