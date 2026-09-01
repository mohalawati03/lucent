import "server-only"

import { resolveEmailChannel } from "./channel"

/**
 * The team-invitation email (§8.12, finished in phase 3). When a manager or the
 * owner invites a colleague, the invitation link is emailed to them through the
 * same channel the digest uses (Resend when RESEND_API_KEY is set, the logging
 * no-op otherwise). The caller learns which of the two happened — "emailed" or
 * "linkOnly" — and the UI says the honest thing in each case; the shareable link
 * is offered either way, because the raw token exists in readable form exactly
 * once and the inviter may still prefer to hand it over directly.
 *
 * The invitee has no stored language preference yet (they have no account), so
 * the email is bilingual by construction: an Arabic block first, then English,
 * each carrying the office name in its own language, the role, and the link.
 */

export type InviteDelivery = "emailed" | "linkOnly"

export type InviteEmailInput = {
  to: string
  role: "staff" | "manager"
  orgNameEn: string
  orgNameAr: string
  link: string
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
  )

const ROLE_LABELS: Record<InviteEmailInput["role"], { en: string; ar: string }> = {
  manager: { en: "Manager", ar: "مدير" },
  staff: { en: "Staff", ar: "موظف" },
}

/** One invitation email's subject and body, Arabic block first, then English. */
export const renderInviteEmail = (
  input: InviteEmailInput
): { subject: string; html: string; text: string } => {
  const role = ROLE_LABELS[input.role]
  const orgEn = input.orgNameEn.trim() || "Lucent"
  const orgAr = input.orgNameAr.trim() || orgEn

  const subject = `دعوة للانضمام إلى ${orgAr} | Invitation to join ${orgEn}`

  const arHeading = `دعوة للانضمام إلى ${orgAr}`
  const arBody = `تمت دعوتك للانضمام إلى فريق ${orgAr} على منصة لوسنت بصفة ${role.ar}. اضغط على الرابط التالي لقبول الدعوة وإنشاء حسابك:`
  const arExpiry = "هذا الرابط شخصي ولاستخدام واحد، فلا تشاركه مع أي شخص آخر."

  const enHeading = `Invitation to join ${orgEn}`
  const enBody = `You have been invited to join the ${orgEn} team on Lucent as ${role.en}. Use the link below to accept the invitation and set up your account:`
  const enExpiry = "This link is personal and single-use, so please do not share it with anyone else."

  const linkBlock = (label: string) =>
    `<p style="margin:16px 0 8px">` +
    `<a href="${escapeHtml(input.link)}" ` +
    `style="display:inline-block;background:#1f2937;color:#ffffff;text-decoration:none;` +
    `padding:10px 18px;border-radius:8px;font-size:15px">` +
    `${escapeHtml(label)}</a></p>` +
    `<p dir="ltr" style="margin:0 0 12px;font-size:12px;color:#555;word-break:break-all">` +
    `${escapeHtml(input.link)}</p>`

  const html =
    `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.7;color:#111;max-width:560px">` +
    `<div dir="rtl" style="text-align:right">` +
    `<h2 style="font-size:18px;margin:0 0 8px">${escapeHtml(arHeading)}</h2>` +
    `<p style="margin:0 0 4px">${escapeHtml(arBody)}</p>` +
    linkBlock("قبول الدعوة") +
    `<p style="margin:0;color:#555;font-size:13px">${escapeHtml(arExpiry)}</p>` +
    `</div>` +
    `<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0" />` +
    `<div dir="ltr" style="text-align:left">` +
    `<h2 style="font-size:18px;margin:0 0 8px">${escapeHtml(enHeading)}</h2>` +
    `<p style="margin:0 0 4px">${escapeHtml(enBody)}</p>` +
    linkBlock("Accept invitation") +
    `<p style="margin:0;color:#555;font-size:13px">${escapeHtml(enExpiry)}</p>` +
    `</div></div>`

  const text =
    `${arHeading}\n${arBody}\n${input.link}\n${arExpiry}\n\n` +
    `${enHeading}\n${enBody}\n${input.link}\n${enExpiry}`

  return { subject, html, text }
}

/**
 * Send the invitation email if a live channel exists. Returns how it actually
 * went out: "emailed" only when a real message left through a live channel;
 * "linkOnly" when no key is configured or the send failed (the invitation
 * itself is already minted either way, so a failed email degrades to the
 * link-sharing flow rather than failing the invite).
 */
export const sendInviteEmail = async (
  input: InviteEmailInput
): Promise<InviteDelivery> => {
  const channel = resolveEmailChannel()
  if (!channel.live) {
    // Log through the no-op so dev/CI still show what would have been sent.
    await channel.send({ to: input.to, ...renderInviteEmail(input) })
    return "linkOnly"
  }
  const result = await channel.send({ to: input.to, ...renderInviteEmail(input) })
  return result.ok ? "emailed" : "linkOnly"
}
