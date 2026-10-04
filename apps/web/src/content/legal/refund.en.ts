import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const refundEn = {
  slug: "refund-policy",
  title: "Refund & Cancellation Policy",
  updated: "2026-10-04",
  intro: `This policy explains how cancellations and refunds work for subscriptions to the services of ${company.legalName} ("Lucent"): what is refundable on each billing cycle, what happens when you cancel, and what happens to your data afterwards. It is written to be read in minutes, and honored in full.`,
  sections: [
    {
      id: "pricing",
      heading: "Plans and billing",
      blocks: [
        {
          type: "p",
          text: "Lucent has two plans, each a flat price with everything unlimited: units, buildings, users, owners, tenants, clients and storage. Property Sales, for offices that sell property, costs 29 OMR a month or 290 OMR a year. Property Management, for offices that manage rentals for owners, costs 49 OMR a month or 490 OMR a year. Archived units are free and count toward nothing. There are no setup, migration or training fees.",
        },
        {
          type: "p",
          text: "Billing is one flat charge per period, and nothing is ever counted. A monthly subscription is charged on the same date each month; an annual subscription is charged once, for ten months' worth, and covers twelve, so two months are free. A change of plan reaches the price from the next billing period, never in the middle of one.",
        },
        {
          type: "p",
          text: "Every subscription can begin with a free week on its plan, with no card. If the week ends without a payment, the workspace becomes read-only, never locked: everything stays visible and exportable, and subscribing restores full use at once.",
        },
        {
          type: "p",
          text: "Payments your office collects through Lucent, such as rent, instalments and deposits, go to your own payment gateway account, set up with your own credentials, and settle directly to you. No money passes through any account Lucent controls.",
        },
      ],
    },
    {
      id: "monthly",
      heading: "Monthly subscriptions",
      blocks: [
        {
          type: "p",
          text: "A monthly subscription is charged on the same date each month until you cancel.",
        },
        {
          type: "p",
          text: "Monthly payments are not refunded, in full or in part: each payment covers the month it pays for, and you can cancel at any time in one click.",
        },
        {
          type: "p",
          text: "When you cancel, your team keeps full access until the end of the month already paid for, with no further charges; the workspace then becomes read-only.",
        },
      ],
    },
    {
      id: "annual",
      heading: "Annual subscriptions",
      blocks: [
        {
          type: "p",
          text: "An annual subscription is paid once and covers 12 months at the price of 10, so two months are free.",
        },
        {
          type: "p",
          text: "A new annual subscription can be refunded in full within 30 days of its start date; after 30 days, payments are not refunded. Cancelling after the first 30 days leaves your office full access to everything until the end of the year already paid for, and the subscription simply does not renew.",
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
          text: "Changing plan or billing cycle is never refunded mid-term; the new price applies from the next billing period.",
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
          text: "Read-only means everything stays visible and exportable while nothing can be edited. You are never locked out of your data, there are no late fees, and full access returns the moment the payment goes through.",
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
          text: "When a subscription ends, the workspace stays read-only for 90 days: everything can still be read and exported, and reactivating is one click and restores full use exactly as you left it. After the 90 days your data is permanently deleted, and the exact deletion date is stated in your cancellation email. Exports are in Excel and PDF.",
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
          text: "Price changes are notified in writing at least 60 days before they apply. They never take effect in the middle of a term already paid for, an annual subscription keeps its price to the end of its term, and nothing is ever charged retroactively.",
        },
        {
          type: "p",
          text: "Offices that subscribed under the earlier per-unit pricing keep those terms until their current term ends, then move to the matching plan with at least 60 days' written notice.",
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
