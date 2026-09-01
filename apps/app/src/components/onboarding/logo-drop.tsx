"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ImageIcon, UploadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { extractDominantColours } from "@/lib/branding/extract-colours"
import { cn } from "@/lib/utils"

/**
 * Step 3's logo control (§8.14): drag, browse, or take a photo, with a live
 * preview the moment a file lands. Skippable, so it never blocks. As soon as an
 * image is in hand it samples the dominant colours from it, in the browser on a
 * downscaled canvas, so step 4 can lead with "we found these in your logo"
 * without a colour library or a round trip.
 */

type Props = {
  initialUrl: string | null
  onSelect: (file: File | null, dominantColours: string[]) => void
  browseLabel: string
  cameraLabel: string
  dropHint: string
  previewAlt: string
}

export const LogoDrop = ({
  initialUrl,
  onSelect,
  browseLabel,
  cameraLabel,
  dropHint,
  previewAlt,
}: Props) => {
  const [preview, setPreview] = useState<string | null>(initialUrl)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const objectUrl = useRef<string | null>(null)

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    },
    []
  )

  const handleFile = useCallback(
    async (file: File | null) => {
      if (!file || !file.type.startsWith("image/")) return
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
      const url = URL.createObjectURL(file)
      objectUrl.current = url
      setPreview(url)

      const colours = await extractDominantColours(url).catch(() => [])
      onSelect(file, colours)
    },
    [onSelect]
  )

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          handleFile(event.dataTransfer.files?.[0] ?? null)
        }}
        className={cn(
          "flex min-h-40 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors",
          dragging ? "border-brand-ink bg-brand-wash" : "border-border bg-muted/40"
        )}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt={previewAlt}
            className="max-h-24 max-w-[70%] object-contain"
          />
        ) : (
          <ImageIcon className="size-10 text-muted-foreground" aria-hidden />
        )}
        <p className="text-sm text-muted-foreground">{dropHint}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => fileInput.current?.click()}
          >
            <UploadIcon aria-hidden />
            {browseLabel}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => cameraInput.current?.click()}
          >
            {cameraLabel}
          </Button>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
      />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
      />
    </div>
  )
}
