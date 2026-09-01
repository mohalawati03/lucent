import "server-only"

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto"

/**
 * Envelope encryption for gateway credentials (§8.5.1). The org's merchant
 * secret keys are AES-256-GCM ciphertext at rest in
 * payment_gateway_connections.credentials_encrypted / webhook_secret_encrypted
 * (bytea), and the plaintext is NEVER returned to the browser — the only thing
 * ever shown is the fingerprint below.
 *
 * ── the key seam, and why it FAILS CLOSED ────────────────────────────────────
 *
 * Supabase Vault / pgsodium is not installed on this project, so the key lives
 * outside the database, in a single secret: PAYMENTS_MASTER_KEY (base64 of 32
 * raw bytes). With no KMS wired up, this master key IS the key-encryption seam;
 * swapping to Supabase Vault or a cloud KMS later changes ONLY this module.
 *
 * The key is read at CALL TIME, not at import, and if it is missing or malformed
 * every encrypt/decrypt/fingerprint THROWS a clear error rather than falling back
 * to plaintext, a zero key, or a weak default. That is the fail-closed contract:
 * until the key is provisioned on live, the whole gateway layer sits inert (no
 * credential can be saved, no webhook secret can be read) while every other
 * feature, the build and the migrations keep running. The blank
 * PAYMENTS_MASTER_KEY in .env.example documents this.
 *
 * Never logs a secret: no plaintext, no key, no ciphertext is written to any
 * log from here.
 */

const ALGO = "aes-256-gcm"
const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16

/**
 * The 32-byte master key, or a thrown error. Fail-closed: a missing or wrong
 * -sized key stops the operation instead of weakening it. Not cached, so
 * rotating the secret on the host takes effect on the next call.
 */
const masterKey = (): Buffer => {
  const raw = process.env.PAYMENTS_MASTER_KEY
  if (!raw) {
    throw new Error(
      "PAYMENTS_MASTER_KEY is not set: the payment-gateway credential store is fail-closed until a 32-byte base64 key is provisioned. See .env.example."
    )
  }
  let key: Buffer
  try {
    key = Buffer.from(raw, "base64")
  } catch {
    throw new Error("PAYMENTS_MASTER_KEY is not valid base64")
  }
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `PAYMENTS_MASTER_KEY must decode to ${KEY_BYTES} bytes (got ${key.length}); generate one with: openssl rand -base64 32`
    )
  }
  return key
}

/** True when a usable master key is present, without throwing — for a health
 *  check or to gate a UI hint. Never exposes the key. */
export const paymentsCryptoReady = (): boolean => {
  try {
    masterKey()
    return true
  } catch {
    return false
  }
}

/**
 * Encrypt a UTF-8 secret to the envelope `iv(12) ‖ authTag(16) ‖ ciphertext`,
 * returned as a Buffer to store directly in the bytea column. Throws (fail
 * -closed) if the master key is absent.
 */
export const encryptSecret = (plaintext: string): Buffer => {
  const key = masterKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv(ALGO, key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, ciphertext])
}

/**
 * Decrypt an envelope produced by encryptSecret back to the UTF-8 plaintext.
 * Throws if the master key is absent (fail-closed), if the blob is too short, or
 * if the GCM auth tag does not verify (tamper detection).
 */
export const decryptSecret = (blob: Buffer): string => {
  const key = masterKey()
  if (blob.length < IV_BYTES + TAG_BYTES + 1) {
    throw new Error("gateway credential blob is too short to be a valid envelope")
  }
  const iv = blob.subarray(0, IV_BYTES)
  const tag = blob.subarray(IV_BYTES, IV_BYTES + TAG_BYTES)
  const ciphertext = blob.subarray(IV_BYTES + TAG_BYTES)
  const decipher = createDecipheriv(ALGO, key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")
}

/**
 * A stable, non-reversible fingerprint of a credential, for display beside the
 * connection (write-only secrets never come back, so this is all the owner ever
 * sees to confirm which key is saved). It is an HMAC-SHA256 under the master key,
 * NOT a bare hash: a bare sha256 of a known-format API key is guessable, so
 * keying it means the fingerprint leaks nothing about the secret and cannot be
 * pre-computed without the master key. Fail-closed with the rest of the module.
 * Returns the first 16 bytes as hex — enough to distinguish keys, short enough to
 * show.
 */
export const fingerprint = (plaintext: string): string => {
  const key = masterKey()
  return createHmac("sha256", key).update(plaintext, "utf8").digest("hex").slice(0, 32)
}

/** Constant-time compare of two fingerprints, for a verify-connection check that
 *  should not leak timing. */
export const fingerprintsEqual = (a: string, b: string): boolean => {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

/** Encrypt a JSON-serialisable credential bundle. The canonical JSON is what the
 *  fingerprint is taken over, so the same credentials always fingerprint alike. */
export const encryptCredentials = (
  credentials: Record<string, string>
): { blob: Buffer; fingerprint: string } => {
  const canonical = canonicalJson(credentials)
  return { blob: encryptSecret(canonical), fingerprint: fingerprint(canonical) }
}

/** Decrypt a credential bundle back to its record form. */
export const decryptCredentials = (blob: Buffer): Record<string, string> => {
  return JSON.parse(decryptSecret(blob)) as Record<string, string>
}

/** Stable key order so the fingerprint of a bundle does not depend on insertion
 *  order. */
const canonicalJson = (obj: Record<string, string>): string => {
  const keys = Object.keys(obj).sort()
  return JSON.stringify(keys.map((k) => [k, obj[k]]))
}
