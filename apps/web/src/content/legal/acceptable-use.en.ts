import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const acceptableUseEn = {
  slug: "acceptable-use",
  title: "Acceptable Use Policy",
  updated: "2026-10-02",
  version: "1.0",
  intro:
    "Lucent is used to run property businesses and to publish listings to the public. This policy sets out what is not allowed, to protect other clients, the people in their records, and the public who read the listings. It forms part of the [Terms of Service](/legal/terms).",
  sections: [
    {
      id: "prohibited",
      heading: "What is not allowed",
      blocks: [
        {
          type: "p",
          text: "You and your users may not use Lucent to:",
        },
        {
          type: "list",
          items: [
            "publish unlawful content on a public listings page;",
            "list property you have no right to market;",
            "publish false or misleading listings, prices or availability;",
            "publish anyone's personal data without a lawful basis;",
            "reverse engineer, resell, sublicense or rent out the platform;",
            "try to access another organisation's data, or to get around the limits of your own account;",
            "load test, scan or scrape the service without our written permission;",
            "send unsolicited bulk messages.",
          ],
        },
      ],
    },
    {
      id: "your-users",
      heading: "Your users",
      blocks: [
        {
          type: "p",
          text: "You are responsible for what your users do in your workspace and on your listings website, and for removing the access of anyone who misuses it.",
        },
      ],
    },
    {
      id: "enforcement",
      heading: "What we do about a breach",
      blocks: [
        {
          type: "p",
          text: "We may take down content or suspend access to stop a breach, as set out in the [Terms of Service](/legal/terms). Unless the risk is immediate, we tell you first and give you a chance to put it right.",
        },
      ],
    },
    {
      id: "report",
      heading: "Reporting misuse",
      blocks: [
        {
          type: "p",
          text: `If you see a listing or a use of Lucent that breaks this policy, tell us at ${company.email} or on WhatsApp at 9232 9300.`,
        },
      ],
    },
  ],
} satisfies LegalDoc
