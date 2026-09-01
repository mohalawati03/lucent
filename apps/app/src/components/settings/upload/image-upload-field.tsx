"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"

import { LogoCropper } from "@/components/settings/logo-cropper"
import {
  formatBytes,
  useFileUpload,
  writeFileInput,
} from "@/components/settings/upload/use-file-upload"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/**
 * THE ONE IMAGE FIELD of the settings surface (founder note: "see how the
 * cropping works here — for the logo and the wide logo and the profile picture
 * — do something similar"). Three fields wore three different inventions
 * before this: the square mark had a crop and a checkbox, the wide lockup had
 * the same crop copied out by hand, and the profile picture had neither, so a
 * person's face was uploaded exactly as their phone took it and the round frame
 * chopped it wherever it landed. One component now, three call sites.
 *
 * ── WHAT IT IS ────────────────────────────────────────────────────────────
 *
 *   1. A DROPZONE — drag a file onto it or click it, both through the same
 *      `useFileUpload` hook, which validates the type and the byte ceiling
 *      before anything crosses the wire and mints/revokes the preview URL.
 *   2. A CROP STEP — the moment an image is in hand a fixed-aspect frame opens
 *      under the field (drag to reposition, a slider to zoom) and the CROPPED
 *      canvas export is what uploads: 512×512 for a square mark and a face,
 *      600×200 for the wide lockup.
 *   3. A REMOVE ACTION — and, because removing a stored image is a destructive
 *      thing to do by accident, an undo beside it until the form is saved.
 *
 * ── WHAT IT DELIBERATELY DOES NOT CHANGE ──────────────────────────────────
 *
 * The crop is written back into the SAME `<input type="file">` the reader
 * picked with, through DataTransfer, so `formData.get("logo")` /
 * `get("avatar")` in the server actions reads the cropped bytes with no new
 * field, no new action and no new storage key. The `remove_*` hidden flag is
 * posted exactly as before. Nothing about what gets STORED moves except that
 * the image is now the crop.
 *
 * ── THE DRESS ─────────────────────────────────────────────────────────────
 *
 * A dashed HAIRLINE frame — the quietest line in the palette — so the zone
 * reads as "put something here" rather than as a second card on a card. Hover
 * and drag paint from the ORG CHAIN and nothing else: `--brand-wash` for the
 * fill, `--brand-accent` for the lit edge, so a re-branded office gets its own
 * colours here for free and no grey ever appears on an active state. The
 * transition is colour only and carries a motion-reduce guard.
 *
 * RTL: every inset is logical, the layout is flex, and the drag itself is
 * physical. No mirroring branch.
 */

export type ImageUploadFieldProps = {
  /** The id AND the form field name — the key the server action already reads. */
  id: string
  name: string
  label: string
  /** The stored image the office has today, or null. */
  currentUrl: string | null
  /** The accept list and ceiling, from the same lib constants the server uses. */
  accept: string
  maxSize: number
  /** The canonical pixel size the crop exports at. */
  targetWidth: number
  targetHeight: number
  /** The hidden flag posted when the reader clears a stored image. */
  removeName: string
  /** The long sentence under the field. Each call site keeps its own. */
  hint: string
  /** Circular crop frame and (by the caller's own preview) a round plate. */
  round?: boolean
  /** JPEG for photographs, PNG where a mark's transparency matters. */
  outputType?: "image/png" | "image/jpeg"
  /** The word under `ui.upload.aspect` that names this field's shape. */
  aspect: "square" | "wide" | "round"
  /**
   * The plate. A render prop rather than three props, because the three fields
   * genuinely differ: a square box, a landscape box, and the shared Avatar
   * primitive at its largest step — which is the only honest preview of a face,
   * since it IS the component every roster row draws.
   */
  renderPreview: (src: string | null) => React.ReactNode
  /** Told about the raw pick, for the logo's dominant-colour sampling. */
  onFileChosen?: (file: File | null) => void
}

export const ImageUploadField = ({
  id,
  name,
  label,
  currentUrl,
  accept,
  maxSize,
  targetWidth,
  targetHeight,
  removeName,
  hint,
  round = false,
  outputType = "image/png",
  aspect,
  renderPreview,
  onFileChosen,
}: ImageUploadFieldProps) => {
  const t = useTranslations("ui.upload")
  const locale = useLocale()

  const [removed, setRemoved] = useState(false)
  const [croppedUrl, setCroppedUrl] = useState<string | null>(null)
  /* Same reasoning as the hook's own url ref: the swap happens where the crop
     arrives, and one empty-deps effect revokes whatever is still held at
     unmount, so no setState ever runs from inside an effect. */
  const croppedUrlRef = useRef<string | null>(null)

  useEffect(
    () => () => {
      if (croppedUrlRef.current) URL.revokeObjectURL(croppedUrlRef.current)
    },
    []
  )

  const dropCropped = useCallback(() => {
    if (croppedUrlRef.current) URL.revokeObjectURL(croppedUrlRef.current)
    croppedUrlRef.current = null
    setCroppedUrl(null)
  }, [])

  const onFile = useCallback(
    (file: File | null) => {
      // A fresh pick invalidates the crop that was on the plate, and it also
      // means the reader is no longer removing anything.
      dropCropped()
      if (file) setRemoved(false)
      onFileChosen?.(file)
    },
    [dropCropped, onFileChosen]
  )

  const maxLabel = formatBytes(
    maxSize,
    { b: t("units.b"), kb: t("units.kb"), mb: t("units.mb") },
    locale
  )

  /* Destructured at the call site rather than kept as one `upload` object: the
     hook hands back a ref alongside its state, and reading that state off the
     shared object during render is what the compiler's ref rule refuses to
     tell apart from reading the ref itself. */
  const {
    file,
    previewUrl,
    isDragging,
    errorMessage,
    inputRef,
    openFileDialog,
    removeFile,
    onInputChange,
    dropzoneProps,
  } = useFileUpload({
    accept,
    maxSize,
    messages: { type: t("errors.type"), size: t("errors.size", { max: maxLabel }) },
    onFile,
  })

  /* The crop settled: put it where the form posts from — the file input itself
     — and show it on the plate, so the plate, the frame and the upload can
     never disagree. */
  const onCropped = useCallback(
    (cropped: File) => {
      writeFileInput(inputRef.current, cropped)
      if (croppedUrlRef.current) URL.revokeObjectURL(croppedUrlRef.current)
      const url = URL.createObjectURL(cropped)
      croppedUrlRef.current = url
      setCroppedUrl(url)
    },
    [inputRef]
  )

  const shown = croppedUrl ?? previewUrl ?? (removed ? null : currentUrl)
  const hasPick = file !== null
  const canRemove = hasPick || (currentUrl !== null && !removed)

  const onRemove = () => {
    // A new pick is dropped first; the stored image comes back under it, which
    // is what a reader who mis-picked actually wants.
    if (hasPick) removeFile()
    else setRemoved(true)
  }

  /* Numbers are passed as STRINGS on purpose: next-intl number-formats numeric
     values per locale, and Arabic must keep the Western digits 0-9 that the
     rest of the product uses. */
  const specs = t("specs", {
    aspect: t(`aspect.${aspect}`),
    size: `${targetWidth} × ${targetHeight}`,
    types: t("types"),
    max: maxLabel,
  })

  /** Quiet text actions, sized for a coarse pointer, kept off the zone click. */
  const action = (onClick: () => void, children: React.ReactNode) => (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      className="inline-flex items-center text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none pointer-coarse:min-h-11"
    >
      {children}
    </button>
  )

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>

      {/* The element the form posts from. Visually hidden — the browser paints
          its own "Choose File / No file chosen" in ITS language, not the
          office's (§5) — but kept in the tab order and pointed at by the Label
          above, so the keyboard opens the picker with Enter exactly as the
          pointer opens it by clicking the zone. */}
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="file"
        accept={accept}
        onChange={onInputChange}
        className="sr-only"
      />

      <div
        {...dropzoneProps}
        onClick={openFileDialog}
        className={cn(
          "flex cursor-pointer flex-wrap items-center gap-4 rounded-lg border border-dashed p-4",
          "transition-colors duration-150 motion-reduce:transition-none",
          /* Rest: the hairline, dashed. Hover and drag paint ONLY from the org
             chain — the wash and the accent — never a grey surface. */
          "border-hairline hover:border-border hover:bg-brand-wash/25",
          isDragging && "border-brand-accent bg-brand-wash/40"
        )}
      >
        {renderPreview(shown)}

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-sm font-medium text-foreground">
            {shown ? t("replaceHint") : t("dropHint")}
          </p>
          {/* The size and aspect hints the founder asked to be visible on the
              zone itself, rather than only in the sentence below the field. */}
          <p className="text-xs text-muted-foreground">{specs}</p>
          {canRemove && (
            <div className="flex flex-wrap items-center gap-x-4 pt-1.5">
              {action(onRemove, t("remove"))}
            </div>
          )}
          {removed && !hasPick && (
            <div className="flex flex-wrap items-center gap-x-4 pt-1.5">
              <span className="text-xs text-muted-foreground">{t("removedNote")}</span>
              {action(() => setRemoved(false), t("undo"))}
            </div>
          )}
        </div>
      </div>

      {errorMessage && (
        <p role="alert" className="text-xs text-destructive-ink">
          {errorMessage}
        </p>
      )}

      {/* The crop stage: appears the moment a file is in hand, and its output
          is what the input above now holds. */}
      {file && (
        <LogoCropper
          id={id}
          file={file}
          targetWidth={targetWidth}
          targetHeight={targetHeight}
          round={round}
          outputType={outputType}
          onCropped={onCropped}
          labels={{
            zoom: t("cropZoom"),
            hint: t("cropHint"),
            frame: t("cropFrame"),
          }}
        />
      )}

      {removed && !hasPick && <input type="hidden" name={removeName} value="1" />}

      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}
