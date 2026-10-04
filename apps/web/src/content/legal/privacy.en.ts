import { company } from "@/content/company"

import type { LegalDoc } from "./types"

export const privacyEn = {
  slug: "privacy",
  title: "Privacy Policy",
  updated: company.effectiveDate,
  intro: `This policy explains how ${company.displayName} collects, uses, and protects personal data on this website, including the forms through which you contact us or request early access.`,
  sections: [
    {
      id: "who-we-are",
      heading: "Who we are",
      blocks: [
        {
          type: "p",
          text: `This website is operated by ${company.legalName} ("Lucent", "we", "us"), Commercial Registration No. ${company.crNumber}, with its registered address at ${company.address}. You can reach us at ${company.email}.`,
        },
      ],
    },
    {
      id: "scope",
      heading: "What this policy covers",
      blocks: [
        {
          type: "p",
          text: `This policy applies to this website (${company.domain}) and to the contact and early-access forms it carries. The Lucent platform products carry their own in-product privacy terms for institutional customers and their users; those terms govern data processed inside the products.`,
        },
      ],
    },
    {
      id: "data-we-collect",
      heading: "Data we collect",
      blocks: [
        { type: "p", text: "We collect only what the site needs to work and what you choose to send us:" },
        {
          type: "list",
          items: [
            "Form submissions: your name, organization, email address, phone number, the system you are interested in, and any message you write.",
            "Subscription requests: your office name, contact person, email, phone number, and the plan and billing cycle you chose.",
            "Preferences: your language (Arabic or English) and theme choice, stored in your browser. The only cookie this site sets is the language-memory cookie; it identifies no one.",
            "Aggregate usage statistics: page views and referrers, collected without cookies or cross-site identifiers (Vercel Web Analytics).",
            "Technical logs: standard server logs such as IP address, browser type, and pages requested, kept for security and reliability.",
          ],
        },
        {
          type: "p",
          text: "We do not use advertising trackers, and we do not build advertising profiles of visitors.",
        },
      ],
    },
    {
      id: "purposes",
      heading: "Why we process it, and on what basis",
      blocks: [
        {
          type: "p",
          text: "We process personal data to respond to your inquiries, to schedule and hold the conversations you request, to provide and improve our services, and to meet our legal obligations. We rely on your consent when you submit a form, on the steps needed before entering a contract with your institution, and on our legitimate interest in keeping the site secure.",
        },
        {
          type: "p",
          text: "We process personal data in line with the Personal Data Protection Law of the Sultanate of Oman (Royal Decree 6/2022) and its implementing regulations.",
        },
      ],
    },
    {
      id: "payments",
      heading: "Payments",
      blocks: [
        {
          type: "p",
          text: `Card payments for Lucent services are processed by Tap Payments. Card data is entered directly with Tap and is never stored by ${company.displayName}. Tap's handling of your data is described in its privacy policy at https://www.tap.company/en-us/privacy`,
        },
      ],
    },
    {
      id: "hosting",
      heading: "Where your data lives",
      blocks: [
        {
          type: "p",
          text: "Form submissions are stored on Supabase infrastructure in the Asia-Pacific (Tokyo) region. The website itself is served through our hosting provider's global network.",
        },
      ],
    },
    {
      id: "sharing",
      heading: "Who we share data with",
      blocks: [
        {
          type: "p",
          text: "We share personal data only with the processors that run our service, and only so far as needed to provide the service. Those processors are our database provider (Supabase), our payment processor (Tap Payments), and our hosting provider. We do not sell personal data, and we do not share it for advertising.",
        },
      ],
    },
    {
      id: "retention",
      heading: "How long we keep it",
      blocks: [
        {
          type: "p",
          text: "We keep form submissions for as long as needed to handle your inquiry and any relationship that follows from it, and we delete them when they are no longer needed or when you ask us to. Technical logs are kept for short, rolling periods.",
        },
      ],
    },
    {
      id: "your-rights",
      heading: "Your rights",
      blocks: [
        {
          type: "p",
          text: `You may ask to access, correct, or delete your personal data, or object to its processing, by writing to ${company.email}. We will respond within a reasonable period and in line with applicable law.`,
        },
      ],
    },
    {
      id: "childrens-data",
      heading: "Children's data",
      blocks: [
        {
          type: "p",
          text: `This website is directed at institutions, not children. On the Lucent platform, institutions such as property companies and schools act as the controllers of the customer records they manage, for example tenant or student data; ${company.displayName} processes that data on their behalf and under their instructions.`,
        },
      ],
    },
    {
      id: "security",
      heading: "Security",
      blocks: [
        {
          type: "p",
          text: "We protect personal data with measures appropriate to its sensitivity, including encryption in transit, access controls, and the isolation of each customer's data. No system is perfectly secure, but we treat the guarding of your data as part of our craft.",
        },
      ],
    },
    {
      id: "changes",
      heading: "Changes to this policy",
      blocks: [
        {
          type: "p",
          text: "We may update this policy from time to time. The date above shows when it was last revised, and material changes will be noted on this page.",
        },
      ],
    },
    {
      id: "contact",
      heading: "Contact",
      blocks: [
        {
          type: "p",
          text: `Questions about this policy or about your data are welcome at ${company.email}, or by post to ${company.address}.`,
        },
      ],
    },
  ],
} satisfies LegalDoc
