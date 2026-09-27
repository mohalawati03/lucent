import "server-only"

/**
 * The dispatch boundary (§8.13, spec line 63: no WhatsApp API and no SMS this
 * step — email plus the in-app centre only). Every outbound notification leaves
 * through a NotificationChannel, so adding a WhatsApp provider later is a new
 * implementation of this interface and nothing at the call sites changes.
 *
 * Today there are two implementations: the Resend email channel, and a safe
 * no-op used when no key is configured (local dev, preview, CI) that logs what it
 * would have sent rather than failing the request. The digest picks between them
 * once, at the top of a run.
 */
export type ChannelMessage = {
  to: string
  subject: string
  /** Pre-rendered HTML body. The digest builds this from the user's language. */
  html: string
  /** Plain-text fallback for clients that will not render HTML. */
  text: string
}

export interface NotificationChannel {
  readonly name: string
  /** True when the channel can actually deliver (a key is present). */
  readonly live: boolean
  send(message: ChannelMessage): Promise<{ ok: boolean; skipped?: boolean }>
}

/**
 * Logs and drops. This is what runs with no RESEND_API_KEY set, so the whole
 * engine — generation, the centre, the digest sweep, the idempotency stamping —
 * runs end to end in development and CI without a live mail account, and live
 * simply needs the key added (see .env.example / the report).
 */
class NoopEmailChannel implements NotificationChannel {
  readonly name = "noop-email"
  readonly live = false
  async send(message: ChannelMessage) {
    console.info(
      `[notifications:email:noop] would send to ${message.to}: ${message.subject}`
    )
    return { ok: true, skipped: true }
  }
}

/**
 * The real one. Talks to Resend's REST API directly with fetch — no SDK
 * dependency to carry — so a key is all live needs. A non-2xx response is logged
 * and reported as a failure to the caller (which leaves the notifications
 * un-stamped, so the next digest run retries them rather than swallowing a
 * delivery). The from-address is configurable; it must be on a domain verified
 * in the Resend dashboard.
 */
class ResendEmailChannel implements NotificationChannel {
  readonly name = "resend"
  readonly live = true
  constructor(
    private readonly apiKey: string,
    private readonly from: string
  ) {}

  async send(message: ChannelMessage) {
    // Belt and braces for the live demo (0046): its persona accounts live at
    // this domain, which has no mailbox behind it. Every demo sender already
    // stands down on its own; this is the line that holds if one forgets.
    if (/@demo\.lucentsuite\.com$/i.test(message.to.trim())) {
      console.info("[notifications:email:resend] demo address, not sent:", message.subject)
      return { ok: true, skipped: true }
    }
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      })
      if (!res.ok) {
        console.error(`[notifications:email:resend] ${res.status} ${await res.text()}`)
        return { ok: false }
      }
      return { ok: true }
    } catch (error) {
      console.error("[notifications:email:resend]", (error as Error).message)
      return { ok: false }
    }
  }
}

/**
 * Choose the channel for a run. RESEND_API_KEY present → the live Resend channel;
 * absent → the logging no-op. RESEND_FROM overrides the default sender.
 */
export const resolveEmailChannel = (): NotificationChannel => {
  const key = process.env.RESEND_API_KEY
  if (!key) return new NoopEmailChannel()
  const from = process.env.RESEND_FROM ?? "Lucent <notifications@lucentsuite.com>"
  return new ResendEmailChannel(key, from)
}
