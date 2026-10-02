import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const slaEn = {
  slug: "sla",
  title: "Service Availability & Support",
  updated: "2026-10-02",
  version: "1.0",
  intro:
    "What you can expect from Lucent's availability and support. These are targets we intend to meet every month, set where we can actually meet them.",
  sections: [
    {
      id: "availability",
      heading: "Availability",
      blocks: [
        {
          type: "p",
          text: "Our target is 99.5% availability in each calendar month, not counting scheduled maintenance. That allows for about three and a half hours of unplanned downtime in a month, and most months should have none.",
        },
      ],
    },
    {
      id: "maintenance",
      heading: "Scheduled maintenance",
      blocks: [
        {
          type: "p",
          text: "Scheduled maintenance is announced at least 48 hours in advance, by email and inside the workspace, and is carried out in the Oman night window, between midnight and 5:00, Muscat time.",
        },
      ],
    },
    {
      id: "support-hours",
      heading: "Support hours",
      blocks: [
        {
          type: "p",
          text: "Sunday to Thursday, 9:00 to 18:00, Oman time, in Arabic and English. For an urgent issue outside these hours, message us on WhatsApp at 9232 9300.",
        },
      ],
    },
    {
      id: "response",
      heading: "Response targets",
      blocks: [
        {
          type: "list",
          items: [
            "Critical, when Lucent is down or unusable for your office: within 4 hours. Outside support hours, report it on WhatsApp.",
            "High, when an important function is not working and there is no way around it: within 1 business day.",
            "Normal, for questions, requests and minor problems: within 2 business days.",
          ],
        },
        {
          type: "p",
          text: "A response means a person has looked at your issue and told you what happens next. The fix itself may take longer, and we keep you told until it is done.",
        },
      ],
    },
    {
      id: "backups",
      heading: "Backups",
      blocks: [
        {
          type: "p",
          text: "Your records are backed up every day, and each backup is kept for 30 days. Uploaded files, such as cheque images and documents, are kept in replicated storage.",
        },
      ],
    },
    {
      id: "channels",
      heading: "How to reach us",
      blocks: [
        {
          type: "p",
          text: `WhatsApp 9232 9300, email ${company.email}, or Lucent support in the workspace's user menu.`,
        },
      ],
    },
    {
      id: "plainly",
      heading: "What we do not promise",
      blocks: [
        {
          type: "p",
          text: "Lucent is run by a small team in Muscat. We do not offer round-the-clock support or 99.9% availability: we would rather publish targets we meet every month than promises we would miss.",
        },
      ],
    },
  ],
} satisfies LegalDoc
