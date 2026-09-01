import { createHash } from "node:crypto"

/**
 * UUIDs are derived from names, never generated randomly, so /units/{id} and
 * every other demo URL survives a reseed. A screenshot or a bug report taken
 * last week still points at the same unit today.
 */
const NAMESPACE = "lucent.property.seed.v1"

export const seedId = (...parts: (string | number)[]): string => {
  const digest = createHash("sha1")
    .update(`${NAMESPACE}:${parts.join(":")}`)
    .digest()

  const bytes = Uint8Array.prototype.slice.call(digest, 0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Buffer.from(bytes).toString("hex")
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-")
}

/** A stand-in for a hashed invitation token — never a usable secret. */
export const seedTokenHash = (...parts: (string | number)[]): string =>
  createHash("sha256").update(`${NAMESPACE}:token:${parts.join(":")}`).digest("hex")
