import { redirect } from "next/navigation"

import { getAssuranceLevel } from "@/lib/auth/mfa"
import { safeReturnPath } from "@/lib/preferences"

/**
 * Owner-role 2FA enforcement (spec §16), consuming the CORE mfa.ts substrate.
 *
 * SCOPE, narrowed deliberately: this now guards the PAYMENT GATEWAY surface
 * and nothing else. It used to sit in front of branding, the organisation
 * profile and receipt numbering too, and that was the wrong trade. Those three
 * are cosmetic or configuration: the worst a stolen session does is change a
 * logo, and the change is visible and reversible in one click. What it cost was
 * real — an owner who had not enrolled a factor was bounced to an enrolment
 * screen every single time they tried to reach their own brand colours, so they
 * never reached them at all. Merchant credentials are different in kind: they
 * are money, they leave the building, and a wrong one is not visible until a
 * tenant's payment lands in a stranger's account. That is where the wall stays.
 *
 * 2FA is still offered and encouraged for everyone on the Security tab; it is
 * simply no longer a door in front of the paint. RLS
 * (organizations_owner_update, org_settings_owner_update) is, as it always was,
 * the real boundary on all four surfaces.
 *
 * The rule the office needs is that it never bricks an owner who has not
 * enrolled yet: every refusal here routes to a page the owner can COMPLETE,
 * never a dead end.
 *
 * Two exits, both non-bricking:
 *   - The owner already has a verified factor but this session is still aal1
 *     (they signed in and never got the challenge, or opened a second tab):
 *     send them to the login-style step-up at /two-factor.
 *   - The owner has no factor at all: send them to the enrolment screen with a
 *     mandatory-prompt flag, where they set one up and land back here at aal2.
 *
 * READ of the workspace and of the settings index stays open throughout — only
 * the gateway page calls this, and the destination is itself a settings page
 * the owner can always reach.
 */
export async function ensureOwnerStepUp(returnTo: string): Promise<void> {
  const { current, next } = await getAssuranceLevel()
  if (current === "aal2") return

  // Normalise so a crafted return value can never bounce the owner off-site.
  const safe = safeReturnPath(returnTo, "/settings")
  const query = `next=${encodeURIComponent(safe)}`

  // A verified factor exists (nextLevel could reach aal2) — this is a step-up,
  // not an enrolment. Otherwise there is nothing to challenge, so enrol first.
  if (next === "aal2") redirect(`/two-factor?${query}`)
  redirect(`/settings/security?enrol=required&${query}`)
}

/**
 * The action-layer twin of ensureOwnerStepUp: a boolean, no redirect. Owner
 * mutations call this AFTER the existing owner check so a direct POST from an
 * aal1 session is refused with a legible error instead of a silent success.
 * Defence in depth on top of the page gate; the database RLS is still the real
 * boundary for cross-org reads.
 */
export async function isStepUpSatisfied(): Promise<boolean> {
  return (await getAssuranceLevel()).current === "aal2"
}
