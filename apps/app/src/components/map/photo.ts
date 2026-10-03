"use client"

import { readPhotoFix, type PhotoFix } from "@/lib/map/exif"

/**
 * A photo from the car, made small before it is queued: one JPEG at most
 * 1600 px on its long edge. Its GPS is read FIRST, from the original file —
 * the canvas re-encode discards all metadata, so the location never leaves
 * the phone inside the image; it travels as the pin's own coordinates.
 */
export const preparePhoto = async (file: File): Promise<{ blob: Blob; fix: PhotoFix | null }> => {
  const fix = await readPhotoFix(file)
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    const scale = longest > 1600 ? 1600 / longest : 1
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("canvas unavailable")
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8))
    if (!blob) throw new Error("encode failed")
    return { blob, fix }
  } finally {
    bitmap.close()
  }
}

export const audioExtension = (type: string): string =>
  type.includes("mp4") || type.includes("aac") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"
