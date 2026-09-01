import {
  assembleOwnerStatement,
  buildStatementBranding,
  type OwnerStatementBranding,
  type OwnerStatementData,
  type OwnerStatementRawRows,
} from "@/lib/pdf/owner-statement-data"
import { createAdminClient } from "@/lib/supabase/admin"

import type { ShareLinkParams } from "./resolve"

/**
 * Regenerate the owner statement behind a share token (§9, §8.15), for the
 * PUBLIC no-login view. The owner_portal_* views filter every row through
 * app.can_read_owner_scope, which answers about auth.uid() — and the service
 * role has none — so a plain admin read of those views returns nothing. 0023's
 * shared_statement_rows() is the bridge: granted to service_role only, it
 * resolves the token, enters the owner's scope for its own transaction, reads
 * the views with an EXPLICIT owner_id filter, and returns the raw share-adjusted
 * rows as jsonb. Nothing here trusts a query param — the token hash is the only
 * input, and the rows come back scoped to exactly its one owner. The §9 share
 * arithmetic already happened in the views; assembleOwnerStatement does only the
 * office accounting on top, the same function the office and portal use.
 */

type OrgJson = Parameters<typeof buildStatementBranding>[0]

type SharedStatementRows = {
  owner_id: string
  buildings: unknown[]
  income: unknown[]
  charges: unknown[]
  expenses: unknown[]
  owner: { name_en: string; name_ar: string | null; management_fee_percent: number | string | null } | null
  org: OrgJson
} | null

export const loadSharedStatement = async (
  rawToken: string,
  params: ShareLinkParams
): Promise<{ data: OwnerStatementData; branding: OwnerStatementBranding } | null> => {
  if (params.kind !== "statement" || !params.periodFrom || !params.periodTo) return null

  const admin = createAdminClient()
  // The definer function is passed the hash, not the raw token — resolve.ts
  // hashed it once; hash again here so the raw token never travels to a query.
  const { hashShareToken } = await import("./resolve")
  const { data, error } = await admin.rpc("shared_statement_rows", {
    p_token_hash: hashShareToken(rawToken),
  })
  if (error) {
    console.error("[share:statement]", error.message)
    return null
  }

  const rows = data as SharedStatementRows
  if (!rows) return null

  const raw: OwnerStatementRawRows = {
    buildings: rows.buildings as OwnerStatementRawRows["buildings"],
    income: rows.income as OwnerStatementRawRows["income"],
    charges: rows.charges as OwnerStatementRawRows["charges"],
    expenses: rows.expenses as OwnerStatementRawRows["expenses"],
    owner: rows.owner,
  }

  const statement = assembleOwnerStatement(raw, {
    buildingId: params.buildingId,
    from: params.periodFrom,
    to: params.periodTo,
  })
  if (!statement) return null

  const branding = await buildStatementBranding(rows.org)
  return { data: statement, branding }
}
