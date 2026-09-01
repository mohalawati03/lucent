# Lucent Website — Founder Handoff

The corporate site is fully rewritten: Home, Solutions, Property & Rentals (with pricing + Founding Partners + FAQ), About, Contact (working lead form), Privacy, Terms, Refund & Cancellation, and a localized 404 — all in English and natively-written Arabic, light and dark themes, statically prerendered.

Run locally: `pnpm --dir apps/web dev` → http://localhost:3000/en and /ar

## 1. Before submitting the site to Tap Payments — content sign-off

- [ ] Fill **`apps/web/src/content/company.ts`**: legal entity name, CR number, registered address, official email, effective date. Every page and legal doc reads from this one file.
- [ ] Add the Supabase hosting region to both privacy docs once chosen (currently `[PLACEHOLDER-REGION]` in `apps/web/src/content/legal/privacy.en.ts` / `privacy.ar.ts`).
- [ ] Replace `[FOUNDER-NAME]` in the founder letter signature (`messages/en.json` + `ar.json`, `about.letter.signature`).
- [ ] Review the three legal documents (both languages) and **remove the "draft — pending review" note blocks** in `apps/web/src/content/legal/*.ts` after sign-off. Confirmed decisions already encoded: pro-rated refunds of unused full months; English prevails; Oman/Muscat governing law; liability cap = 12 months' fees (**counsel to confirm** — flagged inside the Terms).
- [ ] Have a native Arabic reader do one pass over key lines — especially the Property closing «أدخل عقاراتك في النور».
- [ ] Ask your Tap onboarding contact whether the described in-app subscription flow satisfies their "checkout page" requirement before the app ships (their docs list one; everything else in their website checklist is live: descriptions, pricing, About, Terms, Privacy incl. link to Tap's privacy policy, Refund policy, contact info, CR line in the footer).

## 2. Supabase setup (lead capture)

1. Create a project at supabase.com (org "Lucent"; nearest region — Middle East if offered, else eu-central Frankfurt). Store the DB password in a password manager.
2. SQL Editor → run `supabase/migrations/0001_leads.sql` (creates the `leads` table; anonymous visitors can only INSERT — they can never read the list).
3. Project Settings → API → copy **Project URL** and **anon public key** into `apps/web/.env.local` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`) and into the Vercel project's environment variables.
4. Submit the form on the site → confirm the row appears in Table Editor → `leads`.
5. **Launch gate — do not go live without this:** the site promises a reply within two business days. Set up a notification on new leads: Supabase Dashboard → Database → Webhooks → on INSERT into `leads` → send to an email hook (Resend free tier, or Zapier/Make). Interim fallback: a daily calendar reminder to check the table.

Until env vars exist, the form still works in dev (logs the lead to the terminal and shows the success panel); in production without env vars it shows the error state rather than silently dropping leads.

## 3. Deployment notes

- Set `NEXT_PUBLIC_SITE_URL=https://lucentsuite.com` in Vercel env (used by canonical URLs, hreflang, sitemap, OG).
- The repo lives inside OneDrive locally — fine for now, but consider moving it out if you see file-lock/sync churn.
- Verification commands: `pnpm --dir apps/web typecheck && pnpm --dir apps/web lint && pnpm --dir apps/web build`.

## 4. Where things live

- Copy (all of it, both languages): `apps/web/messages/{en,ar}.json` — prices stay literal Western-digit strings ("0.200 OMR") in both languages.
- Legal content: `apps/web/src/content/legal/` (typed TS modules; en/ar section structure is compiler-checked in dev).
- Design tokens & the "Calm Light" utilities: `apps/web/src/app/globals.css`.
- Lead pipeline: `apps/web/src/lib/lead-schema.ts` → `lib/actions/submit-lead.ts` → Supabase `leads` table.
