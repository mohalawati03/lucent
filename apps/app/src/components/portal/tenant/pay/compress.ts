import { FULL_JPEG_QUALITY, FULL_MAX_DIMENSION } from "@/lib/storage/limits"

/**
 * Client-side compression for a bank-transfer receipt (§8.5, §13, §15). The same
 * canvas re-encode the cheque capture and the maintenance photo use: it ships no
 * dependency, and drawing the source through a canvas to JPEG discards ALL
 * metadata, so a phone photo's EXIF and GPS never leave the device.
 * `imageOrientation: "from-image"` bakes the camera rotation into the pixels so a
 * portrait receipt is not stored sideways.
 */
export const compressReceipt = async (file: Blob): Promise<Blob> => {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    const scale = longest > FULL_MAX_DIMENSION ? FULL_MAX_DIMENSION / longest : 1
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)

    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("canvas 2d context unavailable")
    ctx.drawImage(bitmap, 0, 0, width, height)

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", FULL_JPEG_QUALITY)
    )
    if (!blob) throw new Error("image encode failed")
    return blob
  } finally {
    bitmap.close()
  }
}
