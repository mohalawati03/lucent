import { createHash } from "node:crypto"

import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The server-only half of the shareable-link mechanism (§8.15 point 3). The
 * PUBLIC /s/[token] route is the one surface in the app that runs with no
 * session, so the token IS the whole capability and everything here is written
 * to the care of a money surface (0023 carries the DB half of the same argument).
 *
 * The route never queries by the raw token: it hashes it here and calls
 * resolve_share_link (granted to service_role ALONE) with the HASH, so the raw
 * token never reaches a statement that might be logged, and a leaked query log
 * yields only a sha256. resolve_share_link returns a row ONLY when the link is
 * live — not expired, not revoked, not deleted — and returns ONLY that one
 * document's identifying params, never joined document data. A foreign, expired,
 * revoked, unknown or malformed token resolves to nothing, and the route shows
 * the clean "expired" page.
 */

/** The token as create_share_link mints it: 64 lowercase hex characters
 *  (gen_random_uuid twice, hyphens stripped — ~244 bits). Anything else cannot
 *  be a token we issued, so it is rejected before a hash is even computed. */
const TOKEN_RE = /^[0-9a-f]{64}$/

export type ShareLinkParams = {
  orgId: string
  kind: "statement" | "receipt"
  paymentId: string | null
  ownerId: string | null
  buildingId: string | null
  periodFrom: string | null
  periodTo: string | null
  locale: string | null
}

/** sha256 hex of the raw token, matching encode(sha256(...),'hex') in 0023. */
export const hashShareToken = (rawToken: string): string =>
  createHash("sha256").update(rawToken, "utf8").digest("hex")

/**
 * Resolve a raw token to the one document it names, or null. Bumps the view
 * counter as a side effect (inside resolve_share_link), so a resolve is recorded
 * whether it ends in a page view or a download.
 */
export const resolveShareToken = async (
  rawToken: string
): Promise<ShareLinkParams | null> => {
  if (!TOKEN_RE.test(rawToken)) return null

  const admin = createAdminClient()
  const { data, error } = await admin.rpc("resolve_share_link", {
    p_token_hash: hashShareToken(rawToken),
  })
  if (error) {
    console.error("[share:resolve]", error.message)
    return null
  }

  const row = (data as
    | {
        org_id: string
        kind: "statement" | "receipt"
        payment_id: string | null
        owner_id: string | null
        building_id: string | null
        period_from: string | null
        period_to: string | null
        locale: string | null
      }[]
    | null)?.[0]
  if (!row) return null

  return {
    orgId: row.org_id,
    kind: row.kind,
    paymentId: row.payment_id,
    ownerId: row.owner_id,
    buildingId: row.building_id,
    periodFrom: row.period_from,
    periodTo: row.period_to,
    locale: row.locale,
  }
}
