"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

/**
 * A LIGHTWEIGHT IN-FORM CROPPER for the branding logo fields (founder note
 * 74): the moment a file is chosen, a fixed-aspect crop frame appears under
 * the field — drag to position, a slider to zoom — and the CROPPED image is
 * what the form uploads, at the exact pixel size the field's hint names
 * (square 512×512, wide 600×200). No dependency: a <canvas>, pointer events
 * and a range input are the whole machine.
 *
 * HOW THE CROP REACHES THE FORM (the part that must actually fire): the crop
 * is rendered to an offscreen canvas at the target size, turned into an image
 * File, and written back into the SAME <input type="file"> the user picked
 * with, via DataTransfer — so `formData.get("logo")` in the server action
 * reads the cropped bytes with no new field and no action change. The write
 * happens on mount (an immediate centre crop), after every drag, and after
 * every zoom step, debounced a beat so a drag does not mint thirty blobs.
 * If DataTransfer is unavailable (ancient WebKit), the original file simply
 * stays in the input — a worse crop, never a lost upload.
 *
 * IT SERVES THE PROFILE PICTURE TOO (the founder's "do something similar for
 * the logo and wide logo and profile picture"): `round` draws the frame as a
 * circle, which is the crop the avatar will really be shown at everywhere, so
 * a square frame would be a small lie about what the reader is choosing. And
 * `outputType` exists because a FACE is a photograph: PNG is lossless and a
 * 512×512 photograph can land near the avatar bucket's 1 MiB ceiling, while
 * the same crop as JPEG is a tenth of that. Logos keep PNG — a mark needs its
 * transparency.
 *
 * Accessibility: the frame is focusable and pans on arrow keys, and the zoom
 * slider is a labelled native range input. Nothing here animates, so there is
 * no motion to guard.
 *
 * RTL: dragging is physical by nature (the image follows the pointer), and
 * the slider is a native input that mirrors itself; no logical overrides
 * needed.
 */
export const LogoCropper = ({
  file,
  targetWidth,
  targetHeight,
  onCropped,
  labels,
  round = false,
  outputType = "image/png",
  id,
}: {
  /** The raw file the user picked. A new file resets the crop. */
  file: File
  targetWidth: number
  targetHeight: number
  /** Receives the cropped image whenever the crop settles. */
  onCropped: (cropped: File) => void
  labels: { zoom: string; hint: string; frame: string }
  /** Circular frame — for a face, which is drawn round everywhere it appears. */
  round?: boolean
  /** JPEG for photographs, PNG where the mark's transparency matters. */
  outputType?: "image/png" | "image/jpeg"
  /** Distinguishes two croppers on one page (the square and wide logos). */
  id?: string
}) => {
  /* The on-screen frame: a fixed 224pt-wide box at the target's own aspect,
     drawn at 2× for crisp preview on dense screens. */
  const frameW = 224
  const frameH = Math.round((224 * targetHeight) / targetWidth)
  /* Two croppers can stand on one page (the square mark and the wide lockup
     are both 3:1-and-1:1 on the Branding tab), so the slider's id carries the
     caller's own name and not only the geometry. */
  const zoomId = `crop-zoom-${id ?? `${targetWidth}x${targetHeight}`}`

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  /* zoom ≥ 1 multiplies the cover-fit scale; offset is the image's top-left
     in frame px, clamped so the frame is always fully covered. */
  const zoomRef = useRef(1)
  const offsetRef = useRef({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const dragRef = useRef<{ x: number; y: number } | null>(null)
  const commitTimer = useRef<number | null>(null)

  const coverScale = useCallback(() => {
    const img = imageRef.current
    if (!img) return 1
    return Math.max(frameW / img.naturalWidth, frameH / img.naturalHeight)
  }, [frameW, frameH])

  const clampOffset = useCallback(
    (x: number, y: number) => {
      const img = imageRef.current
      if (!img) return { x: 0, y: 0 }
      const scale = coverScale() * zoomRef.current
      const drawW = img.naturalWidth * scale
      const drawH = img.naturalHeight * scale
      return {
        x: Math.min(0, Math.max(frameW - drawW, x)),
        y: Math.min(0, Math.max(frameH - drawH, y)),
      }
    },
    [coverScale, frameW, frameH]
  )

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const img = imageRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const scale = coverScale() * zoomRef.current
    const { x, y } = offsetRef.current
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    /* The canvas backing store is 2× the CSS box; one setTransform maps the
       frame's coordinate space onto it. */
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.drawImage(img, x, y, img.naturalWidth * scale, img.naturalHeight * scale)
  }, [coverScale])

  /** Render the target-size image and hand it up. Debounced by the callers. */
  const commit = useCallback(() => {
    const img = imageRef.current
    if (!img) return
    const out = document.createElement("canvas")
    out.width = targetWidth
    out.height = targetHeight
    const ctx = out.getContext("2d")
    if (!ctx) return
    /* JPEG carries no alpha, so a transparent source would composite onto
       BLACK. White is the ground every avatar surface actually sits on, and
       it is image data rather than page paint, so no palette token belongs
       here. PNG needs none of this. */
    if (outputType === "image/jpeg") {
      ctx.fillStyle = "#ffffff"
      ctx.fillRect(0, 0, out.width, out.height)
    }
    const factor = targetWidth / frameW
    const scale = coverScale() * zoomRef.current * factor
    const { x, y } = offsetRef.current
    ctx.drawImage(img, x * factor, y * factor, img.naturalWidth * scale, img.naturalHeight * scale)
    out.toBlob(
      (blob) => {
        if (!blob) return
        const ext = outputType === "image/jpeg" ? "jpg" : "png"
        onCropped(new File([blob], `cropped.${ext}`, { type: outputType }))
      },
      outputType,
      /* Quality is meaningless for PNG and is simply ignored there. 0.9 keeps
         a face clean while landing an order of magnitude under the ceiling. */
      0.9
    )
  }, [coverScale, frameW, onCropped, outputType, targetWidth, targetHeight])

  const scheduleCommit = useCallback(() => {
    if (commitTimer.current !== null) window.clearTimeout(commitTimer.current)
    commitTimer.current = window.setTimeout(commit, 200)
  }, [commit])

  /* Load the picked file; a fresh pick recentres at zoom 1 and commits an
     immediate centre crop, so a user who never touches the frame still
     uploads at the target size. */
  useEffect(() => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    let cancelled = false
    img.onload = () => {
      if (cancelled) return
      imageRef.current = img
      zoomRef.current = 1
      setZoom(1)
      const scale = Math.max(frameW / img.naturalWidth, frameH / img.naturalHeight)
      offsetRef.current = {
        x: (frameW - img.naturalWidth * scale) / 2,
        y: (frameH - img.naturalHeight * scale) / 2,
      }
      draw()
      commit()
    }
    img.src = url
    return () => {
      cancelled = true
      URL.revokeObjectURL(url)
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current)
    }
    // draw/commit are stable per geometry; re-running on `file` is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  const pan = (dx: number, dy: number) => {
    const { x, y } = offsetRef.current
    offsetRef.current = clampOffset(x + dx, y + dy)
    draw()
  }

  const onZoom = (next: number) => {
    const img = imageRef.current
    if (!img) return
    /* Zoom about the frame's centre: the point under the crosshair stays
       put, which is what a zoom slider is expected to do. */
    const prev = zoomRef.current
    const ratio = (coverScale() * next) / (coverScale() * prev)
    const cx = frameW / 2
    const cy = frameH / 2
    const { x, y } = offsetRef.current
    zoomRef.current = next
    setZoom(next)
    offsetRef.current = clampOffset(cx - (cx - x) * ratio, cy - (cy - y) * ratio)
    draw()
    scheduleCommit()
  }

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvasRef}
        width={frameW * 2}
        height={frameH * 2}
        style={{ width: frameW, height: frameH, touchAction: "none" }}
        className={cn(
          "cursor-move border border-hairline bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          /* A face is drawn round wherever it appears, so the frame that
             chooses it is round too. */
          round ? "rounded-full" : "rounded-md"
        )}
        tabIndex={0}
        role="application"
        aria-label={labels.frame}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return
          pan(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y)
          dragRef.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerUp={(e) => {
          e.currentTarget.releasePointerCapture(e.pointerId)
          dragRef.current = null
          scheduleCommit()
        }}
        onKeyDown={(e) => {
          const step = 8
          if (e.key === "ArrowLeft") pan(step, 0)
          else if (e.key === "ArrowRight") pan(-step, 0)
          else if (e.key === "ArrowUp") pan(0, step)
          else if (e.key === "ArrowDown") pan(0, -step)
          else return
          e.preventDefault()
          scheduleCommit()
        }}
      />
      <div className="flex items-center gap-2">
        <Label htmlFor={zoomId} className="text-xs font-normal text-muted-foreground">
          {labels.zoom}
        </Label>
        <input
          id={zoomId}
          type="range"
          min={100}
          max={300}
          step={5}
          value={Math.round(zoom * 100)}
          onChange={(e) => onZoom(Number(e.target.value) / 100)}
          className="h-1.5 w-40 cursor-pointer accent-brand-accent"
        />
      </div>
      <p className="text-xs text-muted-foreground">{labels.hint}</p>
    </div>
  )
}
