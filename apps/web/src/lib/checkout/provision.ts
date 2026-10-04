import "server-only"

/**
 * The auto-provision handoff: a fire-safe nudge asking the platform to turn a
 * payment into a workspace NOW instead of on the next hourly sweep. The body
 * names the payment ({tap_id} or {paypal_order_id}) and nothing else — the
 * platform fetches the payment from the gateway itself and trusts only that.
 * Both envs absent means the seam is not wired yet: skip silently. A non-ok
 * answer is retried once after a short pause; the final failure logs the id
 * the platform's sweep reconciles by.
 */
export async function nudgeProvision(body: Record<string, string>): Promise<void> {
  const platformUrl = process.env.PLATFORM_INTERNAL_URL
  const webhookSecret = process.env.PROVISION_WEBHOOK_SECRET
  if (!platformUrl || !webhookSecret) return

  const label = JSON.stringify(body)
  try {
    const provision = () =>
      fetch(`${platformUrl}/api/internal/provision`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${webhookSecret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      })
    let response = await provision()
    if (!response.ok) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      response = await provision()
      if (!response.ok) {
        console.error(
          "[checkout] provision handoff failed twice (the hourly sweep will catch up):",
          label,
          response.status
        )
      }
    }
  } catch (caught) {
    console.error("[checkout] provision handoff threw (the hourly sweep will catch up):", label, caught)
  }
}

/**
 * The free week's door (0071): no payment to verify, so the platform is asked
 * to provision the recorded request itself — {trial_request_id} — and the
 * answer is READ, because one case needs saying to the visitor: an email
 * that has already had its free week ("trialUsed"). Everything else that is
 * not a clean start is "pending": the row is recorded, and the platform's
 * hourly sweep provisions any free week still standing, so the visitor is
 * told their invitation is on its way either way.
 */
export async function provisionFreeWeek(requestId: string): Promise<"started" | "trialUsed" | "pending"> {
  const platformUrl = process.env.PLATFORM_INTERNAL_URL
  const webhookSecret = process.env.PROVISION_WEBHOOK_SECRET
  if (!platformUrl || !webhookSecret) return "pending"

  try {
    const response = await fetch(`${platformUrl}/api/internal/provision`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${webhookSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ trial_request_id: requestId }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    })
    const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null
    if (body?.ok) return "started"
    if (body?.error === "trialUsed") return "trialUsed"
    console.error("[checkout] free week not provisioned yet (the hourly sweep will retry):", requestId, response.status, body?.error)
  } catch (caught) {
    console.error("[checkout] free week handoff threw (the hourly sweep will retry):", requestId, caught)
  }
  return "pending"
}
