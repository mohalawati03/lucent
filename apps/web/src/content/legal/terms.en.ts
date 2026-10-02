import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const termsEn = {
  slug: "terms",
  title: "Terms of Service",
  updated: "2026-10-02",
  version: "2.0",
  intro: `These terms govern your office's subscription to Lucent, provided by ${company.legalName} ("Lucent", "we", "us"), and your use of this website. By subscribing, your office ("the client", "you") agrees to them. The [Subscription, Cancellation & Refund Policy](/legal/refunds), the [Acceptable Use Policy](/legal/acceptable-use), the [Privacy Policy](/legal/privacy), the [Data Processing Addendum](/legal/dpa) and [Service Availability & Support](/legal/sla) form part of these terms.`,
  sections: [
    {
      id: "definitions",
      heading: "Definitions",
      blocks: [
        {
          type: "list",
          items: [
            `"Lucent", "we" and "us" mean ${company.legalName}, Commercial Registration No. ${company.crNumber}, Sultanate of Oman.`,
            '"The service" means the Lucent platform: its rental management and property sales modules, the owner, tenant and developer portals, the public listings website, and the emails, documents and exports it produces.',
            '"The client" and "you" mean the office or company that subscribes. "Users" means the people you give access to: your employees, owners, tenants, developers and customers.',
            '"Client data" means everything you and your users put into the service.',
          ],
        },
      ],
    },
    {
      id: "the-service",
      heading: "The service",
      blocks: [
        {
          type: "p",
          text: "Lucent is one platform with two modules. Rental management covers buildings, units, tenants, contracts, post-dated cheques, operating expenses, ancillary income, owner statements and the owner and tenant portals. Property sales covers listings on a public website under your name, the agents responsible for them, customers and commissions, and the developer portal. You can use either module or both; the price is per unit and does not change with the modules you use.",
        },
        {
          type: "p",
          text: "We improve the service continually. Features may change, but we will not remove a core function you rely on without reasonable notice.",
        },
      ],
    },
    {
      id: "accounts",
      heading: "Your account and credentials",
      blocks: [
        {
          type: "p",
          text: "You are responsible for the accuracy of the information you give us, for keeping your users' credentials secret, for the people you give access to and what they do with it, and for removing access when someone leaves. Tell us at once if you suspect an account has been compromised.",
        },
      ],
    },
    {
      id: "acceptable-use",
      heading: "Acceptable use",
      blocks: [
        {
          type: "p",
          text: "You and your users must follow the [Acceptable Use Policy](/legal/acceptable-use). In short: lawful use only, no listing property you have no right to market, no misleading listings, no attempt to reach another organisation's data, and no reselling of the platform.",
        },
      ],
    },
    {
      id: "fees",
      heading: "Fees, billing and refunds",
      blocks: [
        {
          type: "p",
          text: "Fees are set out on the [pricing page](/pricing) and in the [Subscription, Cancellation & Refund Policy](/legal/refunds), which governs billing, how units are counted, cancellation, refunds, non-payment and price changes. Prices are in Omani rials and exclude VAT; where VAT applies under Omani law, it is shown separately on the invoice.",
        },
      ],
    },
    {
      id: "payments",
      heading: "Payments: Lucent never holds your money",
      blocks: [
        {
          type: "p",
          text: "Lucent never receives, holds or transmits money belonging to you, your tenants, your owners or your buyers. Where online payment is enabled in the service, you connect your own merchant account with a payment provider, and the funds settle directly to you.",
        },
        {
          type: "p",
          text: "Lucent is not a payment service provider, a payment aggregator or a money transmitter. It holds no Central Bank of Oman licence of that kind, and carries no obligation of that kind.",
        },
        {
          type: "p",
          text: "Your subscription fees to Lucent are separate: you pay them to Lucent by bank transfer, by card through our payment provider, or by PayPal. Card details are entered with the provider and never stored by Lucent.",
        },
      ],
    },
    {
      id: "not-an-advisor",
      heading: "A record-keeping tool, not an advisor",
      blocks: [
        {
          type: "p",
          text: "Lucent is software for keeping records. It does not provide legal, accounting, tax, valuation or brokerage services. Contracts, notices, statements and reports produced in Lucent are your documents and your responsibility.",
        },
        {
          type: "p",
          text: "You are responsible for complying with Omani tenancy law, municipality requirements, the requirements of the Ministry of Housing and Urban Planning, and any brokerage licensing that applies to your office.",
        },
      ],
    },
    {
      id: "client-data",
      heading: "Your data is yours",
      blocks: [
        {
          type: "p",
          text: "You own your data. Lucent does not. You give Lucent a licence to host, process, back up and display it only to provide the service to you, as described in the [Privacy Policy](/legal/privacy) and the [Data Processing Addendum](/legal/dpa). We do not sell it, and we do not use it for anyone else.",
        },
        {
          type: "p",
          text: "You can export your data at any time. What happens to it after a subscription ends is set out in the [refund policy](/legal/refunds): 90 days of read-only access and export, then permanent deletion.",
        },
        {
          type: "p",
          text: "You are responsible for having a lawful basis to enter the personal data of your tenants, owners, buyers, employees and customers.",
        },
      ],
    },
    {
      id: "third-parties",
      heading: "Services we rely on",
      blocks: [
        {
          type: "p",
          text: "Lucent runs on established providers: Supabase (database, sign-in and file storage), Vercel (hosting), Resend (email), and our payment providers for subscription fees (Tap Payments and PayPal). Each processes data only as far as needed to provide its part of the service. The current list, with links to each provider, is in the [Privacy Policy](/legal/privacy).",
        },
      ],
    },
    {
      id: "listings-site",
      heading: "Your public listings website",
      blocks: [
        {
          type: "p",
          text: "The public listings website shows the properties you choose to publish, under your name. You are responsible for the accuracy and legality of everything you publish there, including prices, availability, descriptions, photos and documents, and for having the right to market each property. Owner details are never shown on it; enquiries go to the agent responsible.",
        },
      ],
    },
    {
      id: "brand",
      heading: "Your name and brand",
      blocks: [
        {
          type: "p",
          text: "The service is presented under your name, logo and colours, and on your own domain where you choose. You confirm that you hold the rights to the names, marks and materials you give us, and you allow us to display them only to provide the service.",
        },
      ],
    },
    {
      id: "intellectual-property",
      heading: "Intellectual property",
      blocks: [
        {
          type: "p",
          text: "Lucent owns the software, its design and its documentation. Your subscription gives your office the right to use the service while it lasts and transfers no other rights. You own your content and your branding.",
        },
      ],
    },
    {
      id: "availability",
      heading: "Availability and support",
      blocks: [
        {
          type: "p",
          text: "Our availability target, maintenance windows, support hours and response times are set out in [Service Availability & Support](/legal/sla).",
        },
      ],
    },
    {
      id: "warranty",
      heading: "No warranty of perfection",
      blocks: [
        {
          type: "p",
          text: "We work hard to keep Lucent accurate and available, but we do not warrant that the software is free of errors or that it will run without interruption. To the extent the law allows, the service is provided as it is. Nothing in these terms limits a liability that cannot be limited under Omani law.",
        },
      ],
    },
    {
      id: "liability",
      heading: "Limitation of liability",
      blocks: [
        {
          type: "p",
          text: "To the extent the law allows, neither party is liable for indirect or consequential loss, including lost profit or lost business, and Lucent's total liability arising from the service is limited to the fees you paid Lucent in the 12 months before the event that gave rise to the claim.",
        },
      ],
    },
    {
      id: "suspension",
      heading: "Suspension and termination",
      blocks: [
        {
          type: "p",
          text: "You can cancel at any time, as set out in the [refund policy](/legal/refunds).",
        },
        {
          type: "p",
          text: "We may suspend or end the service for a serious breach of these terms or of the Acceptable Use Policy, for use that puts the service, other clients or their data at risk, for unlawful use, or for non-payment, which follows the read-only process in the refund policy and never locks you out of your records. Unless the risk is immediate, we give you written notice and a reasonable chance to put things right first.",
        },
        {
          type: "p",
          text: "Either party may end the subscription for a material breach that is not remedied within 30 days of written notice.",
        },
      ],
    },
    {
      id: "law",
      heading: "Governing law and language",
      blocks: [
        {
          type: "p",
          text: "These terms are governed by the laws of the Sultanate of Oman, and the Omani courts have jurisdiction over any dispute arising from them. They are published in Arabic and English; if the two differ, the Arabic version governs.",
        },
      ],
    },
    {
      id: "changes",
      heading: "Changes to these terms",
      blocks: [
        {
          type: "p",
          text: "We may update these terms. The date and version above show the current text. We tell subscribed clients about a material change at least 30 days before it takes effect.",
        },
      ],
    },
    {
      id: "contact",
      heading: "Contact",
      blocks: [
        {
          type: "p",
          text: `Questions about these terms: ${company.email}, or WhatsApp 9232 9300.`,
        },
      ],
    },
  ],
} satisfies LegalDoc
