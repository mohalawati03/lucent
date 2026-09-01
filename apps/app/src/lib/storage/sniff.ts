/**
 * Content-based image validation and metadata stripping, server-side (§15:
 * "validate MIME type by content inspection, not extension ... Strip EXIF from
 * images"). Pure functions over a Buffer with no I/O. The client compressor
 * re-encodes through a canvas, which already discards EXIF, but a caller can
 * bypass the client entirely, so the server re-checks the bytes and strips
 * again rather than trusting the extension or the declared content type.
 */

/**
 * A JPEG's magic number: SOI plus the first marker, FF D8 FF. The cheque image
 * store accepts image/jpeg only (0013), which is exactly what the client
 * compressor always emits, so anything else is rejected here before it reaches
 * storage. Extension and the multipart content-type header are never consulted.
 */
export const sniffJpeg = (buf: Buffer): boolean =>
  buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff

/**
 * Return a JPEG with every metadata segment removed: EXIF and GPS (APP1), the
 * XMP, ICC and Adobe blocks (APP2..APP15) and comments (COM). A phone camera
 * writes the capture location into APP1, so stripping it is a privacy
 * requirement (§15), not only a size saving. APP0 (JFIF) is kept: it carries no
 * PII and some decoders expect it. Entropy-coded scan data after the SOS marker
 * is copied verbatim. Input that is not a JPEG is returned unchanged (the caller
 * sniffs first and rejects non-JPEG before this runs).
 */
export const stripJpegMetadata = (buf: Buffer): Buffer => {
  if (!sniffJpeg(buf)) return buf

  const parts: Buffer[] = [buf.subarray(0, 2)] // SOI
  let i = 2

  while (i + 1 < buf.length) {
    // A marker must start with 0xFF; anything else means we are already inside
    // scan data, so copy the remainder and stop.
    if (buf[i] !== 0xff) {
      parts.push(buf.subarray(i))
      break
    }

    const marker = buf[i + 1]

    // Start of scan: the rest of the file is compressed image data, copy as-is.
    if (marker === 0xda) {
      parts.push(buf.subarray(i))
      break
    }

    // End of image.
    if (marker === 0xd9) {
      parts.push(buf.subarray(i, i + 2))
      break
    }

    // Standalone markers with no length payload (RSTn, TEM).
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(buf.subarray(i, i + 2))
      i += 2
      continue
    }

    // Every other marker carries a 2-byte big-endian length that includes those
    // two bytes.
    if (i + 3 >= buf.length) {
      parts.push(buf.subarray(i))
      break
    }
    const len = buf.readUInt16BE(i + 2)
    const segEnd = i + 2 + len
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe
    if (!isMetadata) parts.push(buf.subarray(i, Math.min(segEnd, buf.length)))
    i = segEnd
  }

  return Buffer.concat(parts)
}
