import "server-only"

/**
 * Files an enquiry in the platform's sales pipeline (0052): POST to the
 * platform's /api/internal/prospects behind the shared secret, where
 * public.prospect_submit makes it a lead due tomorrow and emails the founder.
 * Every web enquiry goes through here — the demo request and the contact form
 * — so none of them lands in an inbox and dies there.
 *
 * "not-configured" when the platform's address or the secret is missing (a
 * local machine without them); "failed" when the platform refused or could
 * not be reached.
 */
export async function fileProspect(
  payload: Record<string, string>
): Promise<"filed" | "not-configured" | "failed"> {
  const base = process.env.PLATFORM_INTERNAL_URL
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!base || !secret) return "not-configured"

  try {
    const response = await fetch(`${base}/api/internal/prospects`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      console.error("[prospects] platform answered", response.status)
      return "failed"
    }
    return "filed"
  } catch (caught) {
    console.error("[prospects] platform unreachable", caught)
    return "failed"
  }
}
