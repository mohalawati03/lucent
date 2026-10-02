import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const privacyEn = {
  slug: "privacy",
  title: "Privacy Policy",
  updated: "2026-10-02",
  version: "2.0",
  intro:
    "This policy explains what personal data Lucent handles, why, where it is kept, who else touches it, and for how long. Lucent plays two roles, and the policy keeps them apart: for the records our clients keep in the platform, we are a processor acting on the client's instructions; for our own website, marketing and sales conversations, we are the controller.",
  sections: [
    {
      id: "who-we-are",
      heading: "Who we are",
      blocks: [
        {
          type: "p",
          text: `${company.legalName}, Commercial Registration No. ${company.crNumber}, Sultanate of Oman. For anything about privacy, write to ${company.email} or message us on WhatsApp at 9232 9300.`,
        },
      ],
    },
    {
      id: "two-roles",
      heading: "Our two roles",
      blocks: [
        {
          type: "p",
          text: "As a processor: the property offices that use Lucent (our clients) decide what goes into their workspace, including the details of their tenants, owners, buyers, employees and customers. That data belongs to the client. We process it only to provide the service, on the client's instructions and under our [Data Processing Addendum](/legal/dpa).",
        },
        {
          type: "p",
          text: "As a controller: for this website, the demo requests and messages you send us, our partner programme, and our own billing of clients, Lucent decides how the data is used and is responsible for it.",
        },
        {
          type: "note",
          text: "Tenant, owner and buyer personal data belongs to the client, and the client is responsible for having a lawful basis to enter it.",
        },
      ],
    },
    {
      id: "what-we-collect",
      heading: "What we collect",
      blocks: [
        {
          type: "list",
          items: [
            "Account data: the names, email addresses, phone numbers and roles of a client's users, and their sign-in records.",
            "Client-entered data: whatever a client records about its tenants, owners, buyers, employees, customers and developers, such as names, contact details, civil ID or CR numbers, contracts, cheques, payments, documents and notes.",
            "Usage logs: the pages and actions used, IP addresses, devices and times, kept for security, troubleshooting and the workspace's audit trail.",
            "Website and marketing data: what you send through our forms (such as your name, office, phone number, area, unit count and message), your language and theme choices, a partner's referral code if you arrived through their link, and cookieless visit counts.",
            "Billing data: a client's invoices and payments to Lucent. Card details are entered with the payment provider and never stored by Lucent.",
          ],
        },
      ],
    },
    {
      id: "purposes",
      heading: "Why we use it, and on what basis",
      blocks: [
        {
          type: "list",
          items: [
            "To provide, secure and support the service: our contract with the client.",
            "To answer demo requests and enquiries and follow them up: your request, and our legitimate interest in replying.",
            "To bill clients and keep the records the law requires: our contract and our legal obligations.",
            "To run our partner programme and pay partners: our agreement with each partner.",
          ],
        },
        {
          type: "p",
          text: "We process personal data in line with the Personal Data Protection Law of the Sultanate of Oman (Royal Decree 6/2022) and its executive regulations. We do not sell personal data, we do not use client data for advertising, and we never use one client's data for another.",
        },
      ],
    },
    {
      id: "where",
      heading: "Where it is kept",
      blocks: [
        {
          type: "p",
          text: "Data at rest is stored with Supabase in its Asia-Pacific (Tokyo) region. The application runs on Vercel, whose servers may process data in transit in other countries, including the United States. Email is sent through Resend.",
        },
      ],
    },
    {
      id: "sub-processors",
      heading: "Sub-processors",
      blocks: [
        {
          type: "list",
          items: [
            "Supabase: database, sign-in and file storage. https://supabase.com/privacy",
            "Vercel: hosting, and cookieless visit counts on our website. https://vercel.com/legal/privacy-policy",
            "Resend: email delivery. https://resend.com/legal/privacy-policy",
            "WhatsApp (Meta): messages you send us on WhatsApp, and our own alerts about new enquiries. https://www.whatsapp.com/legal/privacy-policy",
            "Tap Payments: card payments of subscription fees. https://www.tap.company/en-us/privacy",
            "PayPal: subscription payments, where a client chooses it. https://www.paypal.com/myaccount/privacy/privacyHub",
          ],
        },
        {
          type: "p",
          text: "When a client turns on online payment for its tenants, payment details go to the provider the client connects, under the client's own agreement with that provider. We tell clients before we add or replace a sub-processor.",
        },
      ],
    },
    {
      id: "retention",
      heading: "How long we keep it",
      blocks: [
        {
          type: "list",
          items: [
            "Client data: for as long as the subscription lasts, then 90 days of read-only access and export after it ends, then permanent deletion. Deleted data leaves our daily backups within 30 days.",
            "Technical logs: for short, rolling periods. A workspace's audit trail is part of the client's data and is kept and deleted with it.",
            "Demo requests and enquiries: while we are in touch, and deleted within 24 months of our last contact, or sooner if you ask.",
            "Invoices and payment records that Lucent issues: for as long as Omani law requires.",
          ],
        },
      ],
    },
    {
      id: "rights",
      heading: "Your rights",
      blocks: [
        {
          type: "p",
          text: "Under Omani law you can ask to access, correct, transfer or delete your personal data, withdraw your consent, and object to processing.",
        },
        {
          type: "p",
          text: "If your data is in a client's workspace, for example as a tenant, owner or buyer, make your request to that property office: it controls your data, and we help it respond. If you write to us instead, we pass your request to the office.",
        },
        {
          type: "p",
          text: `For data Lucent controls (this website, our forms and our partner programme), write to ${company.email}. We reply within 30 days.`,
        },
      ],
    },
    {
      id: "security",
      heading: "How we protect it",
      blocks: [
        {
          type: "list",
          items: [
            "Encryption in transit (TLS) and at rest.",
            "Row-level isolation: each organisation's records are separated in the database itself, so one client's users cannot reach another's.",
            "Access logging: changes in a workspace are recorded in its audit trail, and any access by Lucent staff to a client's workspace is time-limited, needs a stated reason, and is logged.",
            "Two-factor authentication for Lucent's own administrators.",
            "Daily backups, each kept for 30 days.",
          ],
        },
      ],
    },
    {
      id: "breaches",
      heading: "If something goes wrong",
      blocks: [
        {
          type: "p",
          text: "If we become aware of a breach affecting personal data, we notify the clients affected without undue delay, and within 72 hours, with what we know, what we are doing about it, and what they should do. We help clients meet their own notification duties.",
        },
      ],
    },
    {
      id: "children",
      heading: "Children's data",
      blocks: [
        {
          type: "p",
          text: "Lucent is built for businesses and is not directed at children. We do not knowingly collect children's personal data. If a client records a minor, for example as a member of a tenant's household, that record is the client's responsibility.",
        },
      ],
    },
    {
      id: "cookies",
      heading: "Cookies",
      blocks: [
        {
          type: "p",
          text: "This website uses a few first-party cookies and browser storage: your language, your light or dark choice, your cookie choice, and, if you arrived through a partner's link, the partner's code for 60 days. Visits are counted with cookieless analytics, which you can switch off from the cookie banner. We use no advertising trackers.",
        },
        {
          type: "p",
          text: "The public listings websites we host for clients use only what they need to work, such as the language, and the same cookieless visit counts.",
        },
      ],
    },
    {
      id: "changes",
      heading: "Changes to this policy",
      blocks: [
        {
          type: "p",
          text: "We may update this policy. The date and version above show the current text, and we tell clients about a material change before it takes effect.",
        },
      ],
    },
  ],
} satisfies LegalDoc
