import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const refundsEn = {
  slug: "refunds",
  title: "Subscription, Cancellation & Refund Policy",
  updated: "2026-10-02",
  version: "2.0",
  intro: `This policy explains how a Lucent subscription is billed, how to cancel it, when money is refunded, what happens if a payment fails, and what happens to your data afterwards. It applies to every subscription with ${company.legalName} ("Lucent") and forms part of the [Terms of Service](/legal/terms).`,
  sections: [
    {
      id: "what-you-pay",
      heading: "What you pay",
      blocks: [
        {
          type: "p",
          text: "Lucent costs 650 baisa a month for each active unit and 100 baisa a month for each archived unit, with a minimum bill of 25 OMR a month. The yearly plan charges ten months and gives you twelve: two months free. Prices are in Omani rials and exclude VAT; where VAT applies under Omani law, it is shown as a separate line on your invoice.",
        },
        {
          type: "p",
          text: "An active unit is one that is let, vacant and available, listed for sale, or reserved. An archived unit is one that was sold or whose management ended, kept with its full record.",
        },
        {
          type: "p",
          text: "There is no setup fee, no data migration fee and no training fee. The monthly price is all you pay.",
        },
      ],
    },
    {
      id: "monthly",
      heading: "Monthly subscriptions",
      blocks: [
        {
          type: "list",
          items: [
            "You can cancel at any time. Cancellation takes effect at the end of the month you have already paid for.",
            "There are no refunds for part of a month.",
            "Your access continues until the end of the paid month.",
          ],
        },
      ],
    },
    {
      id: "yearly",
      heading: "Yearly subscriptions",
      blocks: [
        {
          type: "list",
          items: [
            "You can cancel within 30 days of the start date and receive a full refund, with no reason required.",
            "After 30 days there are no refunds, including partial or pro-rated refunds.",
            "If you cancel after 30 days, your access continues to the end of the year you have paid for, and the subscription does not renew.",
          ],
        },
        {
          type: "p",
          text: "A refund and continued access do not go together: if the 30-day refund is paid, access ends when it is issued.",
        },
      ],
    },
    {
      id: "unit-count",
      heading: "How units are counted",
      blocks: [
        {
          type: "list",
          items: [
            "Your units are counted on the 1st of each month at 00:00, Muscat time.",
            "The count, active and archived units separately, appears on your invoice.",
            "Active units are charged at 650 baisa a month and archived units at 100 baisa a month, and no month is billed below the 25 OMR minimum (250 OMR for a year).",
            "Monthly plan: units added during a month are counted from the next 1st.",
            "Yearly plan: units added during the year are charged pro rata, at 650 baisa for each month left until your renewal, with part of a month counted as a whole month. The addition is invoiced only if it comes to more than 20 OMR; a smaller one is absorbed, and your renewal counts the units in full.",
            "Units you remove or archive count from the next billing cycle. Nothing is refunded for the current one.",
            "A unit with a live tenancy, an active sale listing, or a charge raised this month cannot be archived.",
          ],
        },
      ],
    },
    {
      id: "non-payment",
      heading: "If a payment fails",
      blocks: [
        {
          type: "p",
          text: "A failed payment is never treated as a cancellation.",
        },
        {
          type: "list",
          items: [
            "You have 14 days' grace with full access. We send reminders and retry the payment during that time, and we call you before the grace period ends.",
            "After 14 days the workspace becomes read-only: you can still read and export everything, but you cannot add or change records.",
            "Full access returns as soon as the payment goes through.",
            "There are no late fees.",
          ],
        },
        {
          type: "note",
          text: "Lucent never locks you out of your records because of a payment. Read-only means everything stays visible and exportable.",
        },
      ],
    },
    {
      id: "your-data",
      heading: "Your data after cancellation",
      blocks: [
        {
          type: "list",
          items: [
            "After a subscription ends, your data is kept for 90 days. During that time the workspace is read-only, you can export everything whenever you like, and we will export it for you on request.",
            "Exports cover all your records, in Excel and PDF.",
            "After 90 days your data is permanently deleted. The exact deletion date is stated in your cancellation email.",
            "Reactivating within the 90 days restores everything exactly as you left it.",
            "A custom domain is registered in your own name and stays yours, whatever happens to the subscription.",
          ],
        },
      ],
    },
    {
      id: "price-changes",
      heading: "Price changes",
      blocks: [
        {
          type: "list",
          items: [
            "We give at least 60 days' written notice of any price change.",
            "A yearly subscription keeps its price until the end of its paid term.",
            "Price increases never apply retroactively.",
          ],
        },
      ],
    },
    {
      id: "how-to-cancel",
      heading: "How to cancel or ask for a refund",
      blocks: [
        {
          type: "p",
          text: `Cancel in one click in the workspace (Settings, then Subscription), or write to ${company.email} or on WhatsApp to 9232 9300 with your office's name. We confirm in writing. Any refund goes back to the original payment method; a card refund can take up to 14 business days to appear.`,
        },
      ],
    },
    {
      id: "duplicate-charges",
      heading: "Duplicate or mistaken charges",
      blocks: [
        {
          type: "p",
          text: "A duplicate or mistaken charge is refunded in full to the original payment method within 7 to 14 business days of our confirming the error.",
        },
      ],
    },
  ],
} satisfies LegalDoc
