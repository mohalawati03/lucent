import "server-only"

import { resolveEmailChannel } from "@/lib/notifications/channel"

/**
 * The two emails a partner account ever receives (0047): confirm your
 * address, and reset your password. Written here in both languages — a
 * partner chose one at signup and reads only that one.
 *
 * DEVELOPMENT NEVER SENDS MAIL (the lesson recorded in (auth)/login/actions):
 * outside production the link is written to the server log instead, so the
 * flow stays testable end to end and nothing leaves the building.
 */

type Kind = "verify" | "reset"

const COPY: Record<Kind, Record<"en" | "ar", { subject: string; heading: string; body: string; cta: string; foot: string }>> = {
  verify: {
    en: {
      subject: "Confirm your email — Lucent Partners",
      heading: "Confirm your email",
      body: "Welcome to the Lucent referral programme. Confirm this address to open your partner dashboard, where your link, your referrals and your earnings live.",
      cta: "Confirm my email",
      foot: "If you did not sign up, you can ignore this email.",
    },
    ar: {
      subject: "أكّد بريدك الإلكتروني — شركاء لوسنت",
      heading: "أكّد بريدك الإلكتروني",
      body: "مرحبًا بك في برنامج الإحالة من لوسنت. أكّد هذا العنوان لتفتح لوحة الشريك، حيث رابطك وإحالاتك وأرباحك.",
      cta: "تأكيد بريدي",
      foot: "إن لم تكن أنت من سجّل، فتجاهل هذه الرسالة.",
    },
  },
  reset: {
    en: {
      subject: "Reset your password — Lucent Partners",
      heading: "Reset your password",
      body: "Someone asked to reset the password on your Lucent partner account. If it was you, choose a new one below. The link works once and expires soon.",
      cta: "Choose a new password",
      foot: "If you did not ask for this, you can ignore this email — your password has not changed.",
    },
    ar: {
      subject: "إعادة تعيين كلمة المرور — شركاء لوسنت",
      heading: "إعادة تعيين كلمة المرور",
      body: "طلب أحدهم إعادة تعيين كلمة المرور لحساب الشريك في لوسنت. إن كنت أنت، فاختر كلمة جديدة من الزر أدناه. الرابط يعمل مرة واحدة وتنتهي صلاحيته قريبًا.",
      cta: "اختيار كلمة مرور جديدة",
      foot: "إن لم تطلب ذلك، فتجاهل هذه الرسالة — لم تتغير كلمة المرور.",
    },
  },
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
  )

export const sendPartnerEmail = async (input: {
  kind: Kind
  to: string
  locale: "en" | "ar"
  link: string
}): Promise<void> => {
  const copy = COPY[input.kind][input.locale]

  if (process.env.NODE_ENV !== "production") {
    console.info(
      `[partners:email:dev] no email sent (${input.kind}) to ${input.to}. Open this link:\n${input.link}`
    )
    return
  }

  const dir = input.locale === "ar" ? "rtl" : "ltr"
  const html =
    `<div dir="${dir}" style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#111">` +
    `<h2 style="font-size:18px;margin:0 0 12px">${escapeHtml(copy.heading)}</h2>` +
    `<p style="margin:0 0 16px">${escapeHtml(copy.body)}</p>` +
    `<p style="margin:0 0 20px"><a href="${escapeHtml(input.link)}" style="display:inline-block;background:#131b26;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">${escapeHtml(copy.cta)}</a></p>` +
    `<p style="margin:0;color:#666;font-size:13px">${escapeHtml(copy.foot)}</p>` +
    `</div>`
  const text = `${copy.heading}\n\n${copy.body}\n\n${input.link}\n\n${copy.foot}`

  const result = await resolveEmailChannel().send({ to: input.to, subject: copy.subject, html, text })
  if (!result.ok) console.error("[partners:email]", input.kind, "send failed")
}
