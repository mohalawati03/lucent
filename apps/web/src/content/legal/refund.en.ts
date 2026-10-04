import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const refundEn = {
  slug: "refund-policy",
  title: "Refund & Cancellation Policy",
  updated: company.effectiveDate,
  intro: `This policy explains how cancellations and refunds work for subscriptions to the services of ${company.legalName} ("Lucent"): what is refundable on each billing cycle, what happens when you cancel, and what happens to your data afterwards. It is written to be read in minutes, and honored in full.`,
  sections: [
    {
      id: "pricing",
      heading: "Pricing and how units are counted",
      blocks: [
        {
          type: "p",
          text: "Lucent costs 0.950 OMR per active unit per month. Archived units are free, however many you keep, and never count toward the bill. A month never costs less than 15.000 OMR or more than 250.000 OMR, whatever your unit count. An annual subscription charges 10 months for 12 months of service. There are no setup, import or training fees.",
        },
        {
          type: "p",
          text: "An active unit is one where money is moving or work is happening: rented; vacant and listed for rent; listed for sale; reserved; sold with the buyer still paying instalments; or sold with the handover or paperwork still pending. A unit is archived once nothing is happening in it: sold and fully paid with nothing outstanding, withdrawn by its owner, or no longer managed by your office. A unit with a tenancy, an open sale listing, or any scheduled payment, instalment or cheque cannot be archived.",
        },
        {
          type: "p",
          text: "On the 1st of each month at 00:00, Muscat time, we count your active units. Your invoice shows that count, the rate applied, your archived units marked as free, and whether the minimum or the maximum applied and why. Units removed or archived take effect from the next count, and deleting a unit does not reduce the current month's invoice. A unit restored from the archive during a month is active at once and is billed for the rest of that month, pro rata.",
        },
      ],
    },
    {
      id: "monthly",
      heading: "Monthly subscriptions",
      blocks: [
        {
          type: "p",
          text: "A monthly subscription is billed each month on the count taken on the 1st. Units added during a month are not billed mid-month; they simply appear in the next count.",
        },
        {
          type: "p",
          text: "Monthly payments are not refunded: each payment is a 30-day commitment, and you can cancel at any time in one click.",
        },
        {
          type: "p",
          text: "When you cancel, your team keeps full access until the end of the month already paid for, with no further charges; the workspace then becomes read-only. Units added between cancelling and the end of that month are not billed.",
        },
      ],
    },
    {
      id: "annual",
      heading: "Annual subscriptions",
      blocks: [
        {
          type: "p",
          text: "An annual subscription is paid once and covers 12 months: one month's bill multiplied by 10. You pay for 10 months and use the platform for 12, so two months are free.",
        },
        {
          type: "p",
          text: "A new annual subscription can be refunded in full within the first 30 days; after 30 days, payments are not refunded. Cancelling after the first 30 days instead leaves your office full access to everything until the end of the year already paid for, and the subscription simply does not renew.",
        },
      ],
    },
    {
      id: "annual-additions",
      heading: "Adding units during an annual term",
      blocks: [
        {
          type: "p",
          text: "When your active units rise during the year, the increase is invoiced at the next monthly count: what the added units add to one month's bill at your current per-unit rate, multiplied by the months remaining until your renewal date, with a part month counted as a whole month and capped at 10 months, so adding units never costs more than the annual rate itself. Nothing is ever added beyond the 250.000 OMR monthly maximum. Units added in the final month of the term are not invoiced at all; the renewal invoice counts them instead.",
        },
        {
          type: "p",
          text: "Additions run to your existing renewal date and end with it; there is never a second billing cycle. Small changes are free: an addition is only invoiced once it exceeds 20 OMR, and a smaller one simply rolls into your renewal.",
        },
        {
          type: "p",
          text: "For example, an office paying annually for 40 units has 80 active units at the count on the 1st, with 8 months left until renewal. The addition is invoiced at 40 units multiplied by 0.950 OMR multiplied by 8 months, which is 304.000 OMR, and it runs to the same renewal date. At renewal, the plan is billed on the full count.",
        },
        {
          type: "p",
          text: "After cancelling an annual subscription, units you add through the rest of the paid year are not billed, up to about 50% above the plan you paid for; growing beyond that requires reactivating the subscription.",
        },
      ],
    },
    {
      id: "refunds-and-access",
      heading: "Refunds and access",
      blocks: [
        {
          type: "p",
          text: "A refund and continued access exchange for each other, and you always receive exactly one of the two: when a payment is refunded, access ends when the refund is issued; when a payment is not refunded, access continues to the end of the term it paid for. Never both, and never neither.",
        },
        {
          type: "p",
          text: "Reducing your unit count is not refunded mid-term; the lower count is credited at renewal, and you are billed for the smaller plan from then on.",
        },
      ],
    },
    {
      id: "failed-payments",
      heading: "If a renewal payment fails",
      blocks: [
        {
          type: "p",
          text: "A failed payment is never treated as a cancellation. Your service continues while we retry:",
        },
        {
          type: "list",
          items: [
            "The day it fails: we email you and retry the charge.",
            "After 3 days: we retry again and send a reminder.",
            "After 7 days: we retry again and show a notice inside the workspace.",
            "After 10 days: we call you personally.",
            "After 14 days: the workspace becomes read-only until the payment goes through.",
          ],
        },
        {
          type: "p",
          text: "Read-only means everything stays visible and exportable while nothing can be edited. You are never locked out of your data, and there are no late fees.",
        },
      ],
    },
    {
      id: "your-data",
      heading: "Your data",
      blocks: [
        {
          type: "p",
          text: "A complete export of your data is one click away at any time, during the subscription and after it.",
        },
        {
          type: "p",
          text: "When a subscription ends, the workspace stays read-only for 90 days: everything can still be read and exported, and reactivating is one click and restores full use exactly as you left it. After the 90 days your data is permanently deleted, and the exact deletion date is stated in your cancellation email.",
        },
        {
          type: "p",
          text: "Custom domains are registered by you, in your own name; Lucent only configures the DNS. The domain remains your asset whatever happens to the subscription.",
        },
      ],
    },
    {
      id: "how-to-cancel",
      heading: "How to cancel or request a refund",
      blocks: [
        {
          type: "p",
          text: `Cancelling takes one click in the workspace, at any time. Refund requests go to ${company.email} with your organization's name; we confirm receipt in writing, and any refund is returned to the original payment method.`,
        },
      ],
    },
    {
      id: "duplicate-charges",
      heading: "Duplicate or erroneous charges",
      blocks: [
        {
          type: "p",
          text: "A duplicate or erroneous charge is refunded in full to the original payment method within 7 to 14 business days of our confirming the error.",
        },
      ],
    },
    {
      id: "changes",
      heading: "Changes to this policy",
      blocks: [
        {
          type: "p",
          text: "We may update this policy from time to time. The date above shows when it was last revised. Changes do not reduce the rights of a subscription already paid for.",
        },
        {
          type: "p",
          text: "Price changes are notified in writing at least 60 days before they apply, and never take effect in the middle of a term already paid for.",
        },
      ],
    },
    {
      id: "contact",
      heading: "Contact",
      blocks: [
        {
          type: "p",
          text: `Questions about this policy are welcome at ${company.email}, or by post to ${company.address}.`,
        },
      ],
    },
  ],
} satisfies LegalDoc
