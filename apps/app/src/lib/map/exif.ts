/**
 * Where a photo was taken, read from its EXIF GPS block (founder brief §3,
 * photo capture). Read in the browser from the ORIGINAL file, before the
 * canvas re-encode discards every byte of metadata — the location is used to
 * place the pin and is never uploaded with the image.
 *
 * JPEG only, which is what phones hand a web page (iOS converts HEIC on the
 * way out). No dependency: an APP1 "Exif" segment is a small TIFF structure,
 * and the four GPS tags needed are a few dozen lines to walk.
 */

export type PhotoFix = { lat: number; lng: number; accuracy: number | null }

const readRational = (view: DataView, offset: number, little: boolean): number => {
  const num = view.getUint32(offset, little)
  const den = view.getUint32(offset + 4, little)
  return den === 0 ? 0 : num / den
}

const dms = (view: DataView, offset: number, little: boolean): number =>
  readRational(view, offset, little) +
  readRational(view, offset + 8, little) / 60 +
  readRational(view, offset + 16, little) / 3600

/** Parse the GPS position out of a JPEG's bytes; null when there is none. */
export const parseExifGps = (buffer: ArrayBuffer): PhotoFix | null => {
  const view = new DataView(buffer)
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null

  let offset = 2
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset)
    if ((marker & 0xff00) !== 0xff00) return null
    const length = view.getUint16(offset + 2)
    if (marker === 0xffda || marker === 0xffd9) return null // image data: no EXIF ahead
    if (marker === 0xffe1 && offset + 10 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
      return readTiffGps(view, offset + 10)
    }
    offset += 2 + length
  }
  return null
}

const readTiffGps = (view: DataView, tiff: number): PhotoFix | null => {
  if (tiff + 8 > view.byteLength) return null
  const order = view.getUint16(tiff)
  const little = order === 0x4949
  if (!little && order !== 0x4d4d) return null

  const ifd0 = tiff + view.getUint32(tiff + 4, little)
  if (ifd0 + 2 > view.byteLength) return null
  const entries = view.getUint16(ifd0, little)

  let gpsIfd = 0
  for (let i = 0; i < entries; i += 1) {
    const entry = ifd0 + 2 + i * 12
    if (entry + 12 > view.byteLength) return null
    if (view.getUint16(entry, little) === 0x8825) gpsIfd = tiff + view.getUint32(entry + 8, little)
  }
  if (!gpsIfd || gpsIfd + 2 > view.byteLength) return null

  let latRef = ""
  let lngRef = ""
  let lat: number | null = null
  let lng: number | null = null
  let accuracy: number | null = null

  const count = view.getUint16(gpsIfd, little)
  for (let i = 0; i < count; i += 1) {
    const entry = gpsIfd + 2 + i * 12
    if (entry + 12 > view.byteLength) break
    const tag = view.getUint16(entry, little)
    const valueOffset = tiff + view.getUint32(entry + 8, little)
    switch (tag) {
      case 0x0001:
        latRef = String.fromCharCode(view.getUint8(entry + 8))
        break
      case 0x0003:
        lngRef = String.fromCharCode(view.getUint8(entry + 8))
        break
      case 0x0002:
        if (valueOffset + 24 <= view.byteLength) lat = dms(view, valueOffset, little)
        break
      case 0x0004:
        if (valueOffset + 24 <= view.byteLength) lng = dms(view, valueOffset, little)
        break
      case 0x001f:
        if (valueOffset + 8 <= view.byteLength) accuracy = readRational(view, valueOffset, little)
        break
    }
  }

  if (lat === null || lng === null || (lat === 0 && lng === 0)) return null
  if (latRef === "S") lat = -lat
  if (lngRef === "W") lng = -lng
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng, accuracy }
}

/** Read a File's GPS fix, reading only the first 256 KB where EXIF lives. */
export const readPhotoFix = async (file: Blob): Promise<PhotoFix | null> => {
  try {
    const head = await file.slice(0, 256 * 1024).arrayBuffer()
    return parseExifGps(head)
  } catch {
    return null
  }
}
