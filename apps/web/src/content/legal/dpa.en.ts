import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const dpaEn = {
  slug: "dpa",
  title: "Data Processing Addendum",
  updated: "2026-10-02",
  version: "1.0",
  intro: `This addendum forms part of the [Terms of Service](/legal/terms) between the client, as controller, and ${company.legalName} ("Lucent"), as processor. It applies to the personal data Lucent processes for the client. If you would like a signed copy for your records, ask us at ${company.email}.`,
  sections: [
    {
      id: "subject-matter",
      heading: "Subject matter",
      blocks: [
        {
          type: "p",
          text: "Lucent provides the client's property management and sales platform. To do so, it processes the personal data that the client and its users put into the service.",
        },
      ],
    },
    {
      id: "duration",
      heading: "Duration",
      blocks: [
        {
          type: "p",
          text: "For as long as the subscription lasts, and afterwards through the 90-day export window set out in the [refund policy](/legal/refunds), until the data is deleted.",
        },
      ],
    },
    {
      id: "nature-purpose",
      heading: "Nature and purpose",
      blocks: [
        {
          type: "p",
          text: "Hosting, storing, organising, displaying, backing up, transmitting (for example in the emails and documents the client sends through the service) and deleting personal data, solely to provide the service and support it.",
        },
      ],
    },
    {
      id: "categories",
      heading: "Categories of data and data subjects",
      blocks: [
        {
          type: "list",
          items: [
            "Data subjects: the client's employees and other users; tenants and the members of their households; owners and co-owners; buyers and customers; developers and their staff; guarantors and other contacts.",
            "Personal data: names, contact details, civil ID, passport or CR numbers, addresses, contract, cheque, payment and invoice details, bank details the client enters, documents and photos, messages and notes, and sign-in and usage records.",
            "Sensitive data: none is needed for the service. The client should not enter health or other sensitive data unless the law allows it.",
          ],
        },
      ],
    },
    {
      id: "obligations",
      heading: "Lucent's obligations",
      blocks: [
        {
          type: "p",
          text: "Lucent will:",
        },
        {
          type: "list",
          items: [
            "process the data only on the client's documented instructions, which are the Terms of Service and the client's own use of the service;",
            "make sure everyone who handles the data is bound to confidentiality;",
            "keep in place the security measures described in the [Privacy Policy](/legal/privacy);",
            "help the client answer requests from data subjects and meet its own security and breach-notification duties;",
            "notify the client of a personal data breach without undue delay, and within 72 hours of becoming aware of it;",
            "make available the information needed to show compliance with this addendum.",
          ],
        },
      ],
    },
    {
      id: "sub-processors",
      heading: "Sub-processors",
      blocks: [
        {
          type: "p",
          text: "The client authorises the sub-processors listed in the [Privacy Policy](/legal/privacy). Lucent binds each one to data-protection terms at least as protective as these, remains responsible for them, and tells the client before adding or replacing one. The client may object on reasonable grounds.",
        },
      ],
    },
    {
      id: "transfers",
      heading: "International transfers",
      blocks: [
        {
          type: "p",
          text: "Data is stored in Supabase's Tokyo region and may pass through servers in other countries, including the United States, while in transit. Lucent transfers personal data outside Oman only as Omani law allows, and with protections at least as strong as this addendum.",
        },
      ],
    },
    {
      id: "audit",
      heading: "Audits",
      blocks: [
        {
          type: "p",
          text: "On reasonable written notice, and no more than once a year unless a breach or a regulator requires it, Lucent answers the client's written questions about its compliance and provides the evidence it reasonably can. Any on-site audit is by agreement and at the client's cost.",
        },
      ],
    },
    {
      id: "deletion",
      heading: "Deletion at the end",
      blocks: [
        {
          type: "p",
          text: "When the subscription ends, the client can export its data for 90 days. Lucent then deletes the client's personal data, which leaves the backups within 30 days, unless the law requires Lucent to keep part of it.",
        },
      ],
    },
    {
      id: "precedence",
      heading: "Precedence",
      blocks: [
        {
          type: "p",
          text: "If this addendum and the Terms of Service conflict on the processing of personal data, this addendum prevails.",
        },
      ],
    },
  ],
} satisfies LegalDoc
