import "server-only"

/**
 * A WhatsApp message to the founder the moment a web enquiry is filed (0052):
 * the phone in the pocket, beside the email and the admin bell.
 *
 * It goes through Meta's WhatsApp Cloud API as an approved message TEMPLATE,
 * the only kind a business may send to a number that has not written to it in
 * the last 24 hours. The template is made once in WhatsApp Manager with four
 * body variables, in this order: the person's name, their office, their phone,
 * and what they told us (units, area, plan). .env.example has the wording.
 *
 * Dormant until WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ALERT_TO
 * are all set. Quiet in every failure: by the time it runs the enquiry is in
 * the CRM and on its way by email, so a refused, slow or misconfigured send is
 * logged (without the enquirer's details) and never reaches the visitor.
 */

const DEFAULT_TEMPLATE = "new_demo_request"
const DEFAULT_LANGUAGE = "en"
/** Meta keeps each Graph API version for two years; WHATSAPP_GRAPH_VERSION moves it on. */
const DEFAULT_GRAPH_VERSION = "v23.0"
const TIMEOUT_MS = 6_000

export type EnquiryForAlert = {
  name?: string
  office_name?: string
  phone?: string
  unit_count?: string
  area?: string
  /** 0071: sales or rental — "interest" is an older form's word for it. */
  plan_interest?: string
  interest?: string
}

const WORDS = {
  en: {
    units: (count: string) => `${count} units`,
    plan: { rental: "Manages rentals", sales: "Sells property", both: "Sells and manages rentals" } as Record<string, string>,
  },
  ar: {
    units: (count: string) => `${count} وحدة`,
    plan: { rental: "إدارة الأملاك", sales: "بيع العقارات", both: "بيع العقارات وإدارة الأملاك" } as Record<string, string>,
  },
}

/** Meta refuses a variable that is empty, or holds a newline, a tab or more than four spaces in a row. */
const variable = (value: string | undefined): string => {
  const text = (value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 200)
  return text || "—"
}

/** The template's four body variables, in the template's language. */
export const enquiryVariables = (enquiry: EnquiryForAlert, language: string): string[] => {
  const words = language.startsWith("ar") ? WORDS.ar : WORDS.en
  const details = [
    enquiry.unit_count ? words.units(enquiry.unit_count) : "",
    enquiry.area ?? "",
    ((plan) => (plan && plan !== "unknown" ? (words.plan[plan] ?? plan) : ""))(
      enquiry.plan_interest ?? enquiry.interest
    ),
  ]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ")

  return [
    variable(enquiry.name),
    variable(enquiry.office_name),
    variable(enquiry.phone),
    variable(details),
  ]
}

export const alertFounderOnWhatsApp = async (
  enquiry: EnquiryForAlert
): Promise<{ sent: number; note?: string }> => {
  const token = process.env.WHATSAPP_TOKEN
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
  // Digits only, country code first (96892329300); several numbers, comma-separated.
  const recipients = (process.env.WHATSAPP_ALERT_TO ?? "")
    .split(",")
    .map((number) => number.replace(/\D/g, ""))
    .filter(Boolean)
  if (!token || !phoneNumberId || recipients.length === 0) {
    return { sent: 0, note: "WhatsApp alerts not configured" }
  }

  const version = process.env.WHATSAPP_GRAPH_VERSION || DEFAULT_GRAPH_VERSION
  const language = process.env.WHATSAPP_ALERT_LANGUAGE || DEFAULT_LANGUAGE
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`
  const parameters = enquiryVariables(enquiry, language).map((text) => ({ type: "text", text }))

  let sent = 0
  for (const to of recipients) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: process.env.WHATSAPP_ALERT_TEMPLATE || DEFAULT_TEMPLATE,
            language: { code: language },
            components: [{ type: "body", parameters }],
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (response.ok) {
        sent += 1
        continue
      }
      const detail = (await response.json().catch(() => null)) as {
        error?: { code?: number; message?: string }
      } | null
      console.error(
        "[whatsapp:alert]",
        response.status,
        detail?.error?.code ?? "",
        detail?.error?.message ?? ""
      )
    } catch (caught) {
      console.error("[whatsapp:alert]", caught instanceof Error ? caught.message : caught)
    }
  }
  return { sent }
}
