import {
  FULL_JPEG_QUALITY,
  FULL_MAX_DIMENSION,
  THUMB_JPEG_QUALITY,
  THUMB_MAX_DIMENSION,
} from "@/lib/storage/limits"

/**
 * Client-side compression for cheque images (§8.2 "Compress on upload; thousands
 * of full-resolution images will consume your storage quota", §13 thumbnails).
 * A canvas, not a library: the browser already has everything needed, so this
 * ships no dependency and no extra bytes. Drawing the source through a canvas and
 * re-encoding to JPEG discards ALL metadata, so EXIF and GPS from a phone photo
 * never leave the device; `imageOrientation: "from-image"` bakes the camera's
 * rotation into the pixels first so a portrait photo is not stored sideways. Both
 * variants come from one decode, and the bytes that reach the network are already
 * small.
 */

export type ChequeImageBlobs = { full: Blob; thumb: Blob }

const scaledSize = (
  width: number,
  height: number,
  max: number
): { width: number; height: number } => {
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

const encode = async (
  bitmap: ImageBitmap,
  max: number,
  quality: number
): Promise<Blob> => {
  const { width, height } = scaledSize(bitmap.width, bitmap.height, max)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("canvas 2d context unavailable")
  ctx.drawImage(bitmap, 0, 0, width, height)

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality)
  )
  if (!blob) throw new Error("image encode failed")
  return blob
}

/**
 * Turn a picked or captured image into the two JPEG variants a cheque stores: a
 * full image bounded to FULL_MAX_DIMENSION on its long edge, and a small
 * thumbnail for lists. Neither variant is ever upscaled.
 */
export const compressChequeImage = async (
  file: Blob
): Promise<ChequeImageBlobs> => {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  })
  try {
    const full = await encode(bitmap, FULL_MAX_DIMENSION, FULL_JPEG_QUALITY)
    const thumb = await encode(bitmap, THUMB_MAX_DIMENSION, THUMB_JPEG_QUALITY)
    return { full, thumb }
  } finally {
    bitmap.close()
  }
}
