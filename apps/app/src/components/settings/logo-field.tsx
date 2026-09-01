"use client"

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect } from "react"
import { useTranslations } from "next-intl"

import { ImageUploadField } from "@/components/settings/upload/image-upload-field"
import { extractDominantColours } from "@/lib/branding/extract-colours"
import { LOGO_ACCEPT, MAX_LOGO_BYTES } from "@/lib/settings/logo"

/**
 * The organisation logo fields (§6, §8.12, founder notes 74 and the upload
 * note): the square mark and the wide lockup, both now built on the ONE
 * settings image field — a drag-and-drop zone, type and size validation before
 * anything leaves the browser, a fixed-aspect crop stage, and a remove action
 * with an undo. Everything the two fields used to spell out twice by hand now
 * lives in `upload/image-upload-field.tsx`; these two are the call sites that
 * name the sizes, the keys and the copy.
 *
 * NOTHING ABOUT THE SAVE PATH MOVED. The crop is written back into the same
 * `<input type="file">` the reader picked with, so `formData.get("logo")` and
 * `get("logo_wide")` read the cropped bytes; `remove_logo` and
 * `remove_logo_wide` post exactly as before; the storage keys in
 * lib/settings/logo.ts are untouched.
 *
 * A plain <img> is used for the object-URL preview and the stored logo alike:
 * the logo has no fixed remote host to allowlist for next/image, the same
 * reason OrgLogo runs unoptimized.
 *
 * When a logo is in hand — the stored one on mount, or a fresh file the moment
 * it is chosen — its dominant colours are sampled in the browser (the same
 * extraction the wizard's step 3 runs) and handed up through `onColours`, so
 * the colour picker below can offer "from your logo" swatches. Extraction is
 * best-effort: a CORS-opaque image or an odd file simply reports nothing.
 */

/** The square mark's canonical size (§6): what the rail and PDFs consume. */
const SQUARE_W = 512
const SQUARE_H = 512
/** The wide lockup's canonical size (note 48's 3:1, at print-safe density). */
const WIDE_W = 600
const WIDE_H = 200

export const LogoField = ({
  currentLogoUrl,
  onColours,
}: {
  currentLogoUrl: string | null
  onColours?: (colours: string[]) => void
}) => {
  const t = useTranslations("property.settings.branding")

  // The stored logo's colours, once on mount; a fresh pick overwrites them.
  useEffect(() => {
    if (!currentLogoUrl || !onColours) return
    let cancelled = false
    extractDominantColours(currentLogoUrl)
      .then((colours) => {
        if (!cancelled && colours.length > 0) onColours(colours)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // Intentionally NOT keyed on onColours: run once per stored logo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLogoUrl])

  /* The RAW pick is sampled, not the crop: the swatches are about the office's
     mark, and a crop that happens to cut the emblem out would quietly change
     the palette on offer. */
  const onFileChosen = useCallback(
    (file: File | null) => {
      if (!file || !onColours) return
      const url = URL.createObjectURL(file)
      extractDominantColours(url)
        .then((colours) => onColours(colours))
        .catch(() => {})
        .finally(() => URL.revokeObjectURL(url))
    },
    [onColours]
  )

  return (
    <ImageUploadField
      id="logo"
      name="logo"
      label={t("logo")}
      currentUrl={currentLogoUrl}
      accept={LOGO_ACCEPT}
      maxSize={MAX_LOGO_BYTES}
      targetWidth={SQUARE_W}
      targetHeight={SQUARE_H}
      outputType="image/png"
      aspect="square"
      removeName="remove_logo"
      hint={t("logoHint")}
      onFileChosen={onFileChosen}
      renderPreview={(src) => (
        /* A quiet solid plate INSIDE the dashed zone: two dashed frames one
           within the other would read as a diagram, not a field. */
        <div className="flex h-16 w-32 shrink-0 items-center justify-center rounded-md border border-hairline bg-muted">
          {src ? (
            <img
              src={src}
              alt={t("logoPreviewAlt")}
              className="max-h-14 max-w-28 object-contain"
            />
          ) : (
            <span className="text-xs text-muted-foreground">{t("noLogo")}</span>
          )}
        </div>
      )}
    />
  )
}

/**
 * The WIDE lockup's field (founder note 48): the office's horizontal logo,
 * drawn at the sidebar's head only while the sidebar is EXPANDED — the square
 * mark above keeps the collapsed rail. Optional by design: with no lockup the
 * round mark and the office's name stand there, so the hint says so instead of
 * nagging for a second file.
 *
 * Same manners as the square field — the same three raster types, the same
 * 2 MB ceiling, the same dropzone and crop stage at the lockup's own 3:1
 * (600×200) — but no colour sampling: the square mark is the one source of the
 * "from your logo" swatches, and two fields quietly overwriting each other's
 * reading of the brand would be worse than one. The preview plate is landscape
 * and the image caps at the exact box the expanded rail draws (h-12 max-w-44,
 * org-mark.tsx), so what fits here is what will fit there.
 */
export const WideLogoField = ({
  currentLogoUrl,
}: {
  currentLogoUrl: string | null
}) => {
  const t = useTranslations("property.settings.branding")

  return (
    <ImageUploadField
      id="logo_wide"
      name="logo_wide"
      label={t("logoWide")}
      currentUrl={currentLogoUrl}
      accept={LOGO_ACCEPT}
      maxSize={MAX_LOGO_BYTES}
      targetWidth={WIDE_W}
      targetHeight={WIDE_H}
      outputType="image/png"
      aspect="wide"
      removeName="remove_logo_wide"
      hint={t("logoWideHint")}
      renderPreview={(src) => (
        <div className="flex h-16 w-48 shrink-0 items-center justify-center rounded-md border border-hairline bg-muted">
          {src ? (
            <img
              src={src}
              alt={t("logoWidePreviewAlt")}
              className="max-h-12 max-w-44 object-contain"
            />
          ) : (
            <span className="text-xs text-muted-foreground">{t("noLogoWide")}</span>
          )}
        </div>
      )}
    />
  )
}
