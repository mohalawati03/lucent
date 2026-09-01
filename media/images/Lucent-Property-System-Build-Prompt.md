# Lucent — Property & Rental Management Platform
## Complete Build Specification

> Paste this entire document into Claude Code as the project brief. Follow the build order in §16 — it exists so the system is demoable and sellable long before the last module ships.

---

## 1. What you are building

A bilingual (Arabic/English) multi-tenant SaaS platform for **property management offices in Oman** — companies that manage rental buildings on behalf of landlords. A typical customer manages 25–250 units across several buildings.

**The problem it solves:** these offices run on Excel and paper notebooks. They lose money because post-dated cheques go uncollected, tenancy contracts expire unnoticed, and landlords can't get a straight answer about what their building earned last month.

**The single most important feature is post-dated cheque tracking.** No international property system handles it, and it is how rent actually works in the Gulf. If anything has to be cut, cut it before you cut cheques.

**Product:** Lucent Property. **Company:** Lucent, Sultanate of Oman.

---

## 2. Four levels of user

This architecture determines everything else. Build it first and build it correctly.

```
LEVEL 1 — PLATFORM (Lucent staff)                    admin.lucentsuite.com
  Manages customer organisations, unit counts, subscriptions, invoices,
  grace periods, read-only enforcement.
  Completely separate app surface. Never mixed with customer UI.

LEVEL 2 — ORGANISATION (the property office = paying customer)
                                                     {slug}.lucentsuite.com
  ├─ Owner    full access: billing, settings, branding, delete rights
  ├─ Manager  everything except billing and branding
  └─ Staff    data entry only: no delete, no exports, no financial reports

LEVEL 3 — LANDLORD PORTAL (the office's clients)     {slug}.lucentsuite.com/owner
  A landlord logs in and sees only their own buildings:
  income, occupancy, expenses, statements. Read-only.

LEVEL 4 — TENANT PORTAL (the office's tenants)       {slug}.lucentsuite.com/portal
  A tenant logs in and sees only their own unit:
  contract, rent due, payment history, utility bills, documents. Read-only.
```

Levels 3 and 4 are what make the office look professional to *its* customers. They are a genuine differentiator and the main reason an office chooses Lucent over a spreadsheet. Both are read-only, which keeps them small to build once row-level security is right.

---

## 3. Tech stack — fixed, do not substitute

- **Next.js 15**, App Router, TypeScript strict mode
- **Supabase** — Postgres, Auth, Storage, Row Level Security
- **Tailwind CSS** + **shadcn/ui**
- **next-intl** for internationalisation
- **Vercel** hosting (Pro — supports unlimited custom domains)
- **Resend** for transactional email
- **TanStack Query** for server state
- **Zod** for validation, schemas shared between client and server
- **Recharts** for charts
- **@react-pdf/renderer** or Puppeteer for PDF generation — must support Arabic RTL
- **SheetJS (xlsx)** for Excel import and export

No WhatsApp API and no SMS. Email and in-app notifications only.

---

## 4. Multi-tenancy and data isolation

**Every table holding customer data carries `org_id`.** Isolation is enforced by Postgres Row Level Security, never by application code. Application-layer filtering eventually leaks; RLS does not.

Rules:
- RLS policy on every table. No exceptions. No `USING (true)`.
- Product tables additionally check that the user holds a role for **that product** in `user_product_roles`, and that the org's `org_products` row for it is not cancelled.
- Landlord portal users read only rows reachable through an active `building_owners` row for their `owner_id`, and every money figure they see is share-adjusted.
- Tenant portal users read only rows belonging to their `tenant_id`.
- Platform admins are a distinct role that crosses org boundaries — implement narrowly and log every access.
- **Write isolation tests.** A test suite proving Org A cannot read Org B's rows, that a tenant cannot read another tenant's contract, and that a landlord cannot see another landlord's building, and that a part-owner never sees more than their share, is a hard requirement, not a nice-to-have.

**URL structure — decided now, because Lucent will ship more products.** The subdomain identifies the *client's workspace*; the product is a path inside it:

```
{slug}.lucentsuite.com/property           this app
{slug}.lucentsuite.com/property/owner     landlord portal
{slug}.lucentsuite.com/property/portal    tenant portal
{slug}.lucentsuite.com/                   workspace home — product picker
```

One organisation, one login, one branding setup, many products. When a client later buys another Lucent product it appears inside their existing workspace rather than requiring a new account. Build the routing this way from day one even though only one product exists; retrofitting it later means migrating every client's URLs.

**What is shared across products, and what is not.** Lucent will ship several products to the same organisations. Build the boundary now:

| Shared once, never repeated | Separate per product |
|---|---|
| Organisation profile, CR, address | All operational data |
| Logo, colours, branding | Product-specific settings |
| User accounts and login | Per-product roles |
| Billing, payment method, invoice | Invoice **line** per product |
| Audit log, notifications infrastructure | Product-specific triggers |

Three requirements that are cheap now and expensive to retrofit:

1. **`org_products`** records which products an organisation subscribes to, with its own quantity, rate and billing cycle. Billing reads from this table, never from a hardcoded product.
2. **Roles are per-product** (`user_product_roles`), never a single column on the user row. An accountant may manage property billing and have no access to the gym.
3. **A product switcher in the sidebar**, present from day one. With one product it shows "Property" and a muted "Explore more" entry linking to lucentsuite.com. It costs nothing and puts a quiet upsell in front of every client, every day.

**One invoice, many line items.** A client with two products receives a single monthly or annual invoice with a line per product — not two invoices. This is the whole point of a suite, and it is a genuine advantage over single-product competitors: a second sale needs no new signup, no re-entered branding, and no second payment method.

**Routing:** Next.js middleware resolves the organisation from the subdomain, sets it in request context, and every query scopes to it. Custom domains (`portal.clientname.om` via CNAME) are supported, but subdomain is the default and must work first.

---

## 5. Bilingual Arabic / English

This is a primary differentiator — international competitors are English-only. It has to be genuinely right, not machine-translated.

- **Full RTL layout**, not just translated strings. Use CSS logical properties (`margin-inline-start`, never `margin-left`) throughout. The `dir` attribute switches on `<html>`.
- **Per-user language preference**, not per-organisation. An Omani manager and an Indian accountant in the same office will want different languages.
- **Arabic typography:** IBM Plex Sans Arabic or Noto Sans Arabic. Arabic requires greater line-height than Latin — do not reuse the same value.
- **Numerals:** Western Arabic (0–9) by default even in Arabic UI, matching Omani business documents. Expose as a setting; do not hardcode.
- **Dates:** Gregorian by default, Hijri available as a display option.
- **Every user-facing string** goes through i18n from day one — including error messages, empty states, email templates, PDF labels, and validation messages.
- **PDF and Excel exports must render correctly in Arabic**, including RTL table layout. Test this in week one; it is where Arabic support usually breaks and discovering it late means rewriting the export layer.

---

## 6. White-labeling

Each organisation customises:

- **Logo** — shown in the sidebar, on both portals, in email headers, and on every generated PDF
- **Primary and accent colour** — colour picker, applied as CSS custom properties
- **Organisation name** (Arabic and English)
- **Subdomain slug**, optional custom domain

Implementation: theme values live on the `organizations` row and are injected as CSS variables in the root layout after org resolution. All shadcn/ui components read from those variables. **Never hardcode a brand colour in a component.**

**Enforce contrast.** If a client picks pale yellow, compute an accessible foreground colour rather than trusting the choice. Readability is not negotiable.

**Status colours are semantic and fixed** — cleared, pending, bounced, overdue keep their meaning regardless of the client's theme. A red-branded client still needs red to mean "bounced."

**Lucent branding appears in exactly three places:**
1. A discreet "Powered by Lucent" line in the app footer, linking to lucentsuite.com
2. The login page, small, beneath the client's logo
3. The footer of generated PDFs

Never on the dashboard. The client's brand owns the workspace; yours is a quiet signature.

---

## 7. Data model

**Money is stored as integers in the currency's minor unit.** For Oman that is baisa (1 OMR = 1,000 baisa). Never floats. All money columns are `bigint` with a `_baisa` suffix in the Oman-only schema below; when multi-currency lands, rename to `_minor` and store the currency and its exponent on the organisation. Format for display only at the presentation layer.

```
── PLATFORM ──────────────────────────────────────────────────────────

organizations
  id, name_en, name_ar, slug, custom_domain, logo_url,
  primary_color, accent_color, cr_number, vat_number,
  phone, email, address, governorate, default_language, timezone,
  currency (default OMR), currency_exponent (default 3),
  subscription_status (trial|active|past_due|read_only|cancelled),
  billing_cycle (monthly|annual), billed_units, unit_rate_baisa,
  trial_ends_at, current_period_start, current_period_end,
  grace_period_ends_at, created_at

subscription_invoices           -- ONE invoice per org, covering all products
  id, org_id, invoice_number, period_start, period_end,
  subtotal_baisa, discount_baisa, total_baisa,
  status (draft|sent|paid|overdue|void),
  issued_at, due_at, paid_at, payment_reference, pdf_url

subscription_invoice_lines      -- one line per product
  id, invoice_id, product, quantity, unit_rate_baisa,
  period_start, period_end, amount_baisa, description

unit_count_snapshots            -- taken on the 1st of each month
  id, org_id, counted_at, unit_count, note

── PEOPLE ────────────────────────────────────────────────────────────

users                           -- org staff (Level 2)
  id (auth.users), org_id,
  name, phone, email, language, avatar_url, last_seen_at, is_active
  -- NOTE: no role column. Roles are per-product, see user_product_roles.

user_product_roles              -- a user may manage property but not the gym
  id, org_id, user_id, product (property|gym|school|...),
  role (owner|manager|staff), granted_by, granted_at
  -- org 'owner' role on ANY product grants access to shared settings/billing

org_products                    -- which Lucent products this org subscribes to
  id, org_id, product, status (trial|active|past_due|read_only|cancelled),
  billed_quantity,              -- units for property, members for gym, etc.
  unit_rate_baisa, billing_cycle (monthly|annual),
  activated_at, current_period_start, current_period_end, cancelled_at

owners                          -- landlords (Level 3)
  id, org_id, name_en, name_ar, phone, email, civil_id, cr_number,
  nationality, bank_name, bank_account, iban,
  management_fee_percent, portal_user_id (nullable), notes

tenants                         -- renters (Level 4)
  id, org_id, name_en, name_ar, phone, email, civil_id,
  passport_number, nationality, employer, employer_phone,
  emergency_contact_name, emergency_contact_phone,
  portal_user_id (nullable), notes

── PROPERTY ──────────────────────────────────────────────────────────

buildings
  id, org_id, name_en, name_ar, address_en, address_ar,
  area, governorate, municipality_number, plot_number,
  year_built, total_units, notes
  -- NOTE: no owner_id. Ownership lives in building_owners below.

building_owners                 -- a building may have several owners
  id, org_id, building_id, owner_id,
  share_percent (numeric, 0-100),
  is_primary (bool),            -- the contact the office deals with
  started_at, ended_at (nullable, for ownership transfers), notes
  -- CONSTRAINT: active shares per building must sum to 100

units
  id, org_id, building_id, unit_number, floor,
  type (apartment|villa|shop|office|warehouse|room|land),
  bedrooms, bathrooms, area_sqm, furnished (bool),
  status (vacant|occupied|reserved|maintenance),
  market_rent_baisa, electricity_account, water_account,
  vacant_since (date), notes

── CONTRACTS & MONEY ─────────────────────────────────────────────────

contracts
  id, org_id, unit_id, tenant_id, contract_number,
  start_date, end_date, rent_baisa,
  payment_frequency (monthly|quarterly|semi_annual|annual),
  deposit_baisa, deposit_returned_baisa, deposit_returned_at,
  municipality_attested (bool), attestation_number, attested_at,
  status (draft|active|expiring|expired|terminated|renewed),
  renewed_from_contract_id, terminated_at, termination_reason, notes

cheques                         -- THE CORE TABLE
  id, org_id, contract_id, cheque_number, bank_name, account_name,
  amount_baisa, due_date,
  status (pending|deposited|cleared|bounced|replaced|returned|cancelled),
  deposited_at, cleared_at, bounced_at, bounce_reason,
  replaced_by_cheque_id, image_url, notes

rent_charges                    -- expected rent ledger, generated from contracts
  id, org_id, contract_id, due_date, period_start, period_end,
  amount_baisa, amount_paid_baisa,
  status (upcoming|due|partially_paid|paid|overdue|waived),
  cheque_id (nullable),         -- set when a cheque covers this period
  notes

payments                        -- all money received
  id, org_id, contract_id, rent_charge_id (nullable), cheque_id (nullable),
  amount_baisa, method (cash|cheque|bank_transfer|card|online),
  reference, gateway_session_id, gateway_status,
  received_at, received_by, receipt_number, receipt_pdf_url, notes

expenses                        -- costs charged against a building
  id, org_id, building_id, unit_id (nullable),
  category (maintenance|utilities|municipality|insurance|cleaning|
            security|management_fee|other),
  amount_baisa, expense_date, vendor, invoice_number,
  document_url, billable_to_owner (bool), notes

utility_bills
  id, org_id, unit_id, type (electricity|water|gas|internet|other),
  period_start, period_end, previous_reading, current_reading,
  amount_baisa, due_date, status (unpaid|paid|disputed),
  paid_at, bill_number, responsible (tenant|owner), notes

── OPERATIONS ────────────────────────────────────────────────────────

maintenance_requests
  id, org_id, unit_id, tenant_id, title, description,
  priority (low|normal|urgent), category,
  status (open|assigned|in_progress|resolved|closed),
  assigned_to, vendor_name, vendor_phone, cost_baisa,
  billable_to (owner|tenant|office), photo_urls[],
  created_at, assigned_at, resolved_at, closed_at, resolution_note

documents
  id, org_id, entity_type (contract|tenant|unit|building|owner|cheque|
                           payment|expense|maintenance),
  entity_id, file_url, file_name, file_size, mime_type,
  category (contract|id_copy|cheque_image|receipt|invoice|photo|other),
  visible_to_tenant (bool), visible_to_owner (bool),
  uploaded_by, uploaded_at

notifications
  id, org_id, user_id, type, title_en, title_ar, body_en, body_ar,
  entity_type, entity_id, read_at, created_at

invitations                     -- staff and portal invites
  id, org_id, email, phone, role (manager|staff|owner_portal|tenant_portal),
  linked_entity_id,             -- owners.id or tenants.id for portal invites
  token_hash, expires_at, accepted_at, revoked_at, invited_by, created_at

audit_log
  id, org_id, user_id, action, entity_type, entity_id,
  before_json, after_json, ip_address, user_agent, created_at

org_settings
  org_id, receipt_prefix, receipt_next_number,
  contract_prefix, contract_next_number,
  notification_preferences_json, fiscal_year_start_month

payment_gateway_connections     -- one row per gateway a client connects
  id, org_id,
  provider (thawani|tap|paymob|moyasar|paytabs|telr|network_intl|stripe),
  display_name, currency (OMR|AED|SAR|QAR|KWD|BHD),
  credentials_encrypted,        -- envelope-encrypted blob, never plaintext
  credentials_fingerprint,      -- hash for change detection, safe to display
  webhook_secret_encrypted,
  is_enabled (bool, default false), is_default (bool),
  last_verified_at, last_error, created_by, created_at

payment_webhook_events          -- replay protection + reconciliation
  id, org_id, provider, external_event_id (unique per provider),
  payload_json, signature_verified (bool), processed_at,
  payment_id (nullable), error, received_at
```

**VAT is out of scope.** Residential rent is VAT-exempt in Oman, so most of what these offices collect is untaxed. Do not build VAT calculation. But keep every money field gross-and-net-capable — never bake a single `amount` assumption so deep that adding a tax line later requires a migration of historical rows. Commercial units and Lucent's own subscription invoices may need it eventually.

**Soft deletes.** Every financial and identity table — `contracts`, `cheques`, `rent_charges`, `payments`, `expenses`, `utility_bills`, `tenants`, `owners`, `units`, `buildings` — carries `deleted_at (timestamptz, null)` and `deleted_by`. RLS policies and all queries filter `deleted_at IS NULL` by default. Never hard-delete financial history.

**Index deliberately.** The dashboard hammers `cheques (org_id, status, due_date)` and `contracts (org_id, status, end_date)` on every load. Also index `units (org_id, status)`, `payments (org_id, received_at)`, `building_owners (org_id, owner_id)` and `(building_id)`, and every foreign key.

---

## 8. Modules — organisation app (Level 2)

### 8.1 Dashboard

This screen is the product. If it is good, the demo sells itself. It must answer four questions in under three seconds:

1. **What money is coming in?** Cheques and rent due this week and this month, with totals
2. **What is at risk?** Bounced cheques, overdue rent, contracts expiring within 60 days
3. **What is empty?** Vacant units and how long they have been vacant
4. **How did last month go?** Collected versus expected, as one clear number

**Layout — four bands, top to bottom, in this order:**

```
┌─ BAND 1 · KPI STRIP ──────────────────────────────────────────────┐
│  Collected     Outstanding    Occupancy     Due this week         │
│  this month    now            rate          (cheques + rent)      │
│  12,450 OMR    3,200 OMR      94%           7 items · 4,200 OMR   │
│  ▲ 8% vs last  ▼ 12%          ▲ 2 units     ── sparkline ──       │
└───────────────────────────────────────────────────────────────────┘

┌─ BAND 2 · NEEDS ATTENTION (the task queue) ───────────────────────┐
│  ⚠  3 cheques bounced           → follow up                       │
│  ◷  7 cheques ready to deposit  → mark deposited (bulk)           │
│  ◷  4 contracts expiring < 30d  → renew                           │
│  ⚠  5 rent payments overdue     → view                            │
│  ◷  2 maintenance requests open → assign                          │
│  ◷  3 units vacant > 30 days    → view                            │
└───────────────────────────────────────────────────────────────────┘

┌─ BAND 3 · ANALYTICS ──────────────────┬─ BAND 4 · UPCOMING ───────┐
│  Collections: expected vs collected   │  Next 30 days, by date:   │
│  (12-month bar chart)                 │   12 Aug · 3 cheques      │
│                                       │   15 Aug · contract ends  │
│  Occupancy trend (12-month line)      │   20 Aug · 2 cheques      │
│                                       │   28 Aug · rent due ×5    │
│  Income by building (horizontal bar)  │                           │
└───────────────────────────────────────┴───────────────────────────┘
```

**Band 2 is the most important thing on the page.** It is a live task queue, not a notification list — every row states a count, a plain-language problem, and a verb that resolves it. Rows disappear when the work is done. An empty queue reads "Nothing needs attention," and that is a satisfying state the manager will work toward.

Order rows by urgency, not category: bounced cheques and overdue rent always sit above expiring contracts and vacancies.

**Rules for the whole screen:**

- **Action cards, not vanity metrics.** "7 cheques due this week — 4,200 OMR" is useful. "Total units: 143" is not. Every number is clickable and opens the filtered list behind it.
- **Every KPI carries a comparison** — versus last month, or versus the same month last year. A number without context is decoration.
- **Global filters** at the top: date range and building. They apply to all four bands.
- **Role-aware.** Staff see Band 2 only — the work queue, no financial totals. Managers and Owners see everything.
- **Loads in under one second.** Precompute the heavy aggregates in a scheduled job or a materialised view rather than running six aggregate queries on every page load. This screen is opened dozens of times a day.
- **Skeleton loaders per band**, so the task queue appears before the charts finish.
- Charts respect the client's brand colour for the primary series; status colours stay semantic.

### 8.2 Cheque management — build this exceptionally well

Lifecycle: `pending → deposited → cleared`, or `→ bounced → replaced`.

Required:
- **List and calendar views**, filterable by status, bank, building, owner, date range
- **Bulk actions** — select 20 cheques and mark all deposited. Offices deposit in batches; doing this one at a time is why they'd abandon the product.
- **Bounced flow** — record reason, link the replacement cheque, preserve full history and the chain of replacements
- **Image capture** — phone camera capture, not just file upload. The manager is holding the cheque. Compress on upload; thousands of full-resolution images will consume your storage quota.
- **Automatic schedule generation** — creating a contract with quarterly payments generates four cheque records with correct due dates. This single feature saves an office hours per contract and is your strongest demo moment.
- Alerts at 7 days and 1 day before due date

A bounced cheque is legally actionable in Oman. The image plus a timestamped record of deposit and bounce is evidence — say that when selling.

### 8.3 Contracts

- Create, renew, terminate. Renewal copies the prior contract and links back to it, preserving history.
- **On creation, generate the full rent schedule** into `rent_charges` — one row per payment period for the contract term. This is what makes "who owes what" answerable. Cheques, when provided, link to the charges they cover.
- **Automatic status transitions** via scheduled job: `active → expiring` at 60 days out, `expiring → expired` on end date. A daily job also flips `rent_charges` from `due` to `overdue`.
- Generate a printable tenancy contract PDF in Arabic or English on the client's letterhead.
- Deposit tracking with an explicit returned/withheld record and date.
- Municipality attestation fields — Omani tenancy contracts are registered with the municipality, and offices track this.

### 8.4 Buildings, units, owners

- Owners hold **shares** in buildings (see `building_owners`); buildings hold units. A building may have several owners and an owner may hold several buildings.
- Vacancy tracking with a days-vacant counter driven by `vacant_since`.
- **Unit history** — every contract, tenant, payment, and maintenance request that unit has ever had, on one timeline. Lives on the unit page (§8.4.2).
- Each building has a visual floor-plan page — see §8.4.1.

### 8.4.1 Building view — the floor plan

Every building has a visual page. This is the screen clients will show other people, so it carries the brand.

**Design principle: only problems get colour.** The default state of the grid is quiet monochrome — occupied units are a soft filled neutral, vacant units are an outline. Colour appears *only* where something needs attention. A building where everything is in order looks calm and nearly empty of colour, and that restraint is what reads as expensive. A rainbow grid reads as cheap software.

**Layout — floors stacked, units in a row per floor:**

```
    ┌──────────────────────────────────────────────────┐
    │  Al Noor Building              [ photo header ]  │
    │  Al Khuwair · 24 units · 92% occupied            │
    └──────────────────────────────────────────────────┘

      Occupancy  |  Payments          ← segmented toggle

    Floor 3    ▢301   ▢302   ▫303   ▢304
    Floor 2    ▢201   ▢202   ▢203   ▢204 ●
    Floor 1    ▢101   ▢102   ▢103   ▫104

               ▢ occupied   ▫ vacant   ● needs attention
```

**Two views, one segmented control:**

- **Occupancy** — occupied (filled neutral), vacant (outline), reserved (outline, dashed), maintenance (hatched)
- **Payments** — the daily view. Paid and current is plain neutral, exactly like a unit with nothing wrong. Only overdue and bounced carry a mark: a thin accent border and a small dot in the corner. Due-soon is a lighter version of the same. Vacant stays an outline.

**Accessibility is not optional here.** Roughly 8% of men have some colour vision deficiency, and this product's users are mostly men in their fifties. Every state is distinguishable by **fill, border weight, and an icon** — never by hue alone. Each unit's status is also in its `aria-label` and in the hover tooltip as plain text.

**Interaction:**
- **Hover** a unit — small tooltip: tenant name, rent, contract end date
- **Click** a unit — navigate to the **full unit page** (§8.4.2), not a drawer. It has a real URL that can be shared and printed.
- The floor number on the left filters the list view below to that floor

**Building photo:** optional upload, shown as a restrained header band behind the building name with a dark scrim for legibility. It exists to make the page feel like *their* building, not as a feature. No 3D, no rotation, no zoom — those look impressive once and get in the way forever.

**Build cost:** two to three days, entirely from data you already have. Do not over-engineer it.

### 8.4.2 Unit page

A permanent page per unit, at `/units/{id}`. Everything about one unit, in one place, printable.

- **Header:** unit number, building, floor, type, area, current status
- **Current tenant and contract:** name, contact, rent, dates, days remaining, deposit held
- **Money:** rent charges with paid/outstanding, all payments with downloadable receipts, all cheques with status
- **Utilities:** bills for this unit
- **Maintenance:** open and historical requests
- **Documents:** contract copies, ID copies, photos
- **History timeline:** every tenant, contract, and payment this unit has ever had, oldest to newest

Actions available from here: record a payment, raise a maintenance request, renew or terminate the contract, upload a document.

### 8.5 Payments and receipts

Record every method: **cash, cheque, bank transfer, card, and online gateway**.

- **Generate a numbered PDF receipt** the moment a payment is recorded, on the client's letterhead, in the tenant's language. Sequential per organisation, never reused, configurable prefix. These offices currently write receipts from a carbon book — this is a visible daily upgrade and worth demonstrating.
- Receipt is emailed to the tenant and appears in their portal automatically.
- Bank transfer is a first-class method with a reference field. It is common between Omani businesses and costs nothing, unlike card fees.

**Online payments — pluggable gateway architecture:**

Do **not** hardcode any single provider. Lucent will expand across the GCC, and each market has different gateways: Thawani and Paymob in Oman, Tap and Network International across the GCC, Moyasar and PayTabs in Saudi, Telr in the UAE. A client may also arrive already using one.

Define a single `PaymentProvider` interface and implement each gateway as an adapter behind it:

```ts
interface PaymentProvider {
  readonly id: string
  readonly supportedCurrencies: Currency[]
  createCheckoutSession(input: {
    amountMinorUnits: number      // baisa for OMR, fils for AED, halalas for SAR
    currency: Currency
    reference: string             // your payment id
    idempotencyKey: string
    successUrl: string
    cancelUrl: string
    customer?: { name?: string; email?: string; phone?: string }
  }): Promise<{ sessionId: string; redirectUrl: string }>

  verifyWebhook(raw: Buffer, headers: Headers, secret: string): WebhookResult
  getPaymentStatus(sessionId: string): Promise<PaymentStatus>
  refund(sessionId: string, amountMinorUnits?: number): Promise<RefundResult>
}
```

Build the Thawani adapter first — it is the Oman market and it already denominates in baisa, matching the internal money representation. Then Tap, which covers most of the GCC. The rest can follow when a market demands them.

**Currency is per organisation, minor units throughout.** Every GCC currency uses a different minor unit (OMR, KWD and BHD use 1,000; AED, SAR and QAR use 100). Store the exponent on the organisation and never assume 1,000 outside Oman.

**The rule that must be architecturally enforced:** each organisation connects **their own** merchant account. Checkout sessions are created against the client's credentials, and funds settle to the client's own wallet and bank account. **Money must never pass through a Lucent-controlled account.** Doing so would make Lucent a payment aggregator, requiring Central Bank of Oman licensing and equivalent regulation in every other market. Lucent is a technical integration only.

Build this so it is impossible by construction, not merely avoided by convention: there is no Lucent merchant credential anywhere in the payment path, and the session-creation code has no code path that can fall back to a platform account.

All gateways are **disabled by default** and must be explicitly enabled per organisation.

### 8.5.1 Payment security requirements

These are hard requirements. Treat a violation as a build failure.

**Credentials**
- Client gateway keys are **envelope-encrypted** (AES-256-GCM) with the data key held in Supabase Vault or a KMS — never in a database column, never in an environment variable checked into anything.
- Secret keys are **write-only from the UI.** Once saved they are never returned to the browser, not even masked. Show only the fingerprint and last-updated date.
- Rotating or removing credentials is an audit-logged event, and it notifies the organisation owner by email.
- Only the org **Owner** role may view or change gateway settings. Never Manager, never Staff.

**Card data**
- **Hosted checkout only.** Card details never touch Lucent servers or Lucent code. This keeps you in PCI DSS SAQ-A, the lowest compliance burden, and it is the only defensible position for a one-person company.
- Never log a full payment payload. Never store a PAN, CVV, or full card number under any circumstance.

**Webhooks**
- **Signature verification is mandatory** on every provider. An unverified webhook is rejected and logged — never processed "just this once."
- **Replay protection:** persist `external_event_id` with a unique constraint. A duplicate event is acknowledged and discarded.
- **Idempotency:** every checkout session carries an idempotency key. Processing the same event twice must never create two payment rows or double-credit a contract.
- Verify the webhook's stated amount and currency against the stored payment record before marking it paid. Never trust an amount that arrives from outside.
- Webhook endpoints are rate-limited and respond within 5 seconds, doing real work asynchronously.

**General**
- Payment endpoints are rate-limited per organisation and per IP.
- All gateway calls are server-side only. No provider SDK is ever loaded in the browser beyond the hosted redirect.
- Reconcile daily: a scheduled job compares provider-reported settled payments against `payments` rows and flags mismatches for review.
- Never expose internal payment IDs in URLs that a tenant could enumerate — use unguessable tokens.

### 8.6 Expenses

Track costs against buildings and units so owner statements are accurate: maintenance, utilities, municipality fees, insurance, cleaning, security, management fee. Flag whether each is billable to the owner. Attach the invoice document.

### 8.7 Utility bills

Manual entry — Omani utility providers do not expose APIs to third parties, so do not attempt integration.

- Record per unit: type, period, amount, due date, responsible party
- Optional meter readings with automatic consumption calculation; the amount field always remains manually editable
- Mark paid/unpaid; visible in the tenant portal

### 8.8 Maintenance requests

- Raised by the tenant from their portal, or by office staff
- Assign to a vendor, track status, record cost, mark billable to owner or tenant
- Photo attachments from the tenant
- Feeds into expenses and owner statements

### 8.9 Reports

- **Owner statement** — per owner, per period: rent collected, outstanding, expenses, management fee, net payable, **share-adjusted and using the ownership shares in force during that period**. Can be run per building or combined across an owner's whole portfolio. This is the report that makes the office look competent to its landlords.
- **Rent roll** — every unit with tenant, rent, contract dates
- **Collections** — expected versus collected, by building and by month
- **Vacancy** — with days vacant and lost revenue
- **Cheque register** — all cheques by status and date
- **Expense summary** — by category and building

All exportable to PDF and Excel, in both languages, on the client's letterhead.

### 8.10 Import and export

**Import is make-or-break for onboarding.** Nobody types 200 units by hand, and slow onboarding is what caps a solo founder.

- CSV/Excel upload with a column-mapping interface
- **Validation preview** showing exactly what will be created and which rows have errors, before anything is committed
- Downloadable templates for buildings, units, owners, **ownership shares**, tenants, contracts, cheques
- Partial import: fix errors, re-upload only those rows
- Duplicate detection on civil ID, unit number within building, cheque number

**Export:** every list view exports to Excel. A full account archive export is available at any time — this is both a sales argument and the cancellation policy.

### 8.11 Global search

A single search box in the top bar, reachable with `Cmd/Ctrl+K`, searching across tenants, units, buildings, owners, contracts, and cheque numbers in both Arabic and English. Results grouped by type, keyboard-navigable.

Office staff answer the phone and need to find a tenant by name, phone, or unit number in two seconds. Without this they will navigate through three screens every time, and it is the difference between the product feeling fast and feeling slow. Use Postgres full-text search with an Arabic-aware configuration, plus trigram matching for phone numbers and unit numbers.

### 8.12 Team and account settings

- **Invite staff by email**, assign role, resend or revoke invitations
- Deactivate a user without deleting them, so their audit history survives
- Organisation profile: names, CR number, address, contact details, logo, colours
- Numbering settings: receipt and contract prefixes and next numbers
- Onboarding wizard — specified in full in §8.14

### 8.13 Notifications

In-app notification centre plus a daily email digest through Resend. Triggers: cheque due in 7 days, cheque due tomorrow, cheque bounced, contract expiring at 60/30/7 days, unit vacant beyond 30 days, maintenance request raised, payment received.

Per-user preferences for what is emailed. Design the notification dispatch behind an interface so a WhatsApp provider can be added later without touching call sites.

### 8.14 First-run onboarding wizard

**This is the most important screen in the product after the dashboard.** It replaces you driving to their office and setting things up by hand. If it works, onboarding costs you nothing and you can sell to a 40-unit office profitably. If it doesn't, every customer becomes a site visit and the business doesn't scale.

**Who is using it:** an office owner in his fifties, moderate computer confidence, possibly Arabic-first, who has never used software like this. He will abandon at the first screen that confuses him. Design for him, not for yourself.

#### Core rules

- **One question per screen.** Never a form with twelve fields.
- **Plain language, no jargon.** "How many buildings do you manage?" — never "Configure your property portfolio."
- **Large type and large targets.** Minimum 16px body, buttons at least 48px tall. Generous spacing.
- **Everything is skippable.** "I'll do this later" on every step, always visible. A skipped step becomes a card on the dashboard checklist.
- **Saved after every step.** He can close the browser at step 4 and resume at step 4 tomorrow.
- **Always a back button.** Never a dead end, never a trap.
- **Progress shown as "Step 3 of 8"** — not a vague bar. He needs to know it ends.
- **No blocking validation.** Warn, don't refuse. If he types a phone number oddly, accept it and let him fix it later.

#### The steps

**0 · Language** — before anything else, in both languages side by side: العربية / English. Everything after this is in his language.

**1 · Welcome** — in the **Lucent theme**. One sentence about what happens next and how long it takes ("about 5 minutes"). One button.

**2 · Your office** — name in Arabic and English, phone, CR number. Four fields, the only screen with more than one.

**3 · Your logo** — drag, browse, or take a photo. Skippable. Show a live preview as soon as it uploads.

**4 · Your colours** — **this is the signature moment of the whole product.** Offer 6 preset palettes as large swatches plus a custom picker. If a logo was uploaded, extract its dominant colours and offer them first — "we found these in your logo." When he picks, the entire wizard animates from the Lucent theme into *his* theme: sidebar, buttons, accents, all of it, in one smooth 400ms transition. He watches the software become his. Nothing else in the product will impress a first-time user as much, and it costs almost nothing to build.

**5 · How many buildings?** — three big cards: **One building** · **2 to 5** · **6 or more**. This routes everything after it. Choosing "6 or more" offers the Excel import path instead of manual entry.

**6 · Who owns them?** — plain framing: **"I own the buildings myself"** · **"I manage them for other owners"** · **"Both"**. If he manages for others, ask whether any building has more than one owner (inherited, split between family). Only if he says yes does the wizard ever mention percentage shares — otherwise never show that complexity.

**7 · Add your first building** — name, then location. **Location is a map pin, not a typed address:** show a map centred on his governorate, let him drop a pin or search. Typing an Omani address into a text field is exactly where a less confident user gives up.

**8 · Add the units** — the highest-value screen in the wizard. Do not make him type 24 units. Ask three things: how many floors, how many units per floor, and the numbering style (101, 102… or 1, 2, 3…). Then **generate them all and show the result for confirmation**: "We created 24 units: 101–104, 201–204, 301–304…" with an edit button. Turning ten minutes of typing into three taps is the moment he decides this software is worth paying for.

**9 · Invite your team** — email addresses, or skip. Most will skip. That is fine.

**10 · Done** — in **his** theme now. Show what was created ("1 building, 24 units, ready to go") and one clear next action: add your first tenant. Then land him on the dashboard.

#### After the wizard

The dashboard shows a **setup checklist card** for anything skipped — add your logo, add tenants, add contracts, invite your team — with progress. It disappears permanently once complete or once dismissed. This is what catches the steps he skipped without nagging him during setup.

#### Motion

Smooth but restrained. Steps slide horizontally, 250–300ms, easing out. The theme change in step 4 is the one deliberately noticeable animation in the whole product — everything after the wizard is fast and still. **Respect `prefers-reduced-motion`:** transitions become instant crossfades, and the theme change applies without animating.

#### Building it

The wizard is a separate route group from the main app, with its own minimal layout — no sidebar, no navigation, nothing to click away to. State persists to the database on every step, not to browser storage. It must work well on a tablet and on a 1366×768 laptop screen.

---

### 8.15 Artifacts that leave the office

**This section is a growth mechanism, not a feature list.** The office's landlords and tenants are the people who spread the word. A landlord who owns buildings knows other landlords — including ones whose buildings are managed by *other* offices. Every document and screen that reaches them is marketing that costs nothing.

Design these five things to a higher standard than anything staff-facing.

**1 · The owner statement PDF — the single most-shared artifact in the product**

It gets printed, emailed, and forwarded on WhatsApp. It should look like a private bank statement, not a spreadsheet export.

- The office's logo and colours, generous white space, a clear typographic hierarchy
- One headline number — net payable to the owner — with the detail beneath it
- Tabular figures, aligned columns, no gridline clutter
- A small, tasteful "Powered by Lucent · lucentsuite.com" line in the footer. This is your entire referral channel; make it discreet enough to be dignified and legible enough to be read.
- Correct in Arabic RTL, and identical in quality to the English version

**2 · Receipts**

Hundreds go out every month, one per payment. Same treatment: office branding, clean layout, printable, Lucent footer line. A tenant who receives a proper PDF receipt instead of a carbon-copy slip notices.

**3 · Share by WhatsApp, not email attachment**

WhatsApp is how business documents move in Oman. Every statement and receipt has a **Share** button producing a short, expiring, unguessable link to a mobile-optimised view of that document, with a download option. One tap to send to a landlord or tenant.

Cheaper than email, far more likely to be opened, and each link is a small branded page rather than a file buried in a chat.

**4 · The landlord portal invitation**

A landlord's first contact with your software is this email. Branded to the office, one sentence explaining what it is, one large button. No jargon, no account creation, no password — magic link straight into their portfolio view.

**5 · Mobile-first portals**

Landlords and tenants will open their portals on a phone, almost never on a laptop. Build both portals mobile-first and only then widen them for desktop — the opposite of the main app, which is laptop-first. A portal that is awkward on a phone is a portal nobody visits twice.

### 8.16 Interaction polish

Small things, but they are the difference between software people tolerate and software people recommend.

- **Undo, not confirm.** Deleting or bulk-updating shows a toast with an Undo button for 10 seconds rather than an "are you sure?" dialog. Faster for the confident user, safer for the nervous one, and it feels expensive.
- **Bulk actions everywhere**, not only on cheques. Any list with checkboxes gets them.
- **Inline editing** in tables for single fields — rent, phone, notes. Do not open a modal to change one number.
- **Saved views.** "Overdue in Al Khuwair" as a one-click filter he can name and return to.
- **Recently viewed** in the search palette before he types anything. He returns to the same tenants repeatedly.
- **Quick add** — a persistent `+` for the four things created most: tenant, contract, payment, maintenance request.
- **Print stylesheets on every page.** These offices print. A page that prints badly looks unfinished, and a page that prints beautifully gets shown to people.
- **Empty states that instruct**, with a single primary action and no illustration clutter.
- **Optimistic UI on the daily actions** — marking cheques deposited, recording a payment. It must feel instantaneous.
- **Keyboard shortcuts** for power users: `/` to search, `n` for new, `Esc` to close. Documented on a `?` overlay. Invisible to everyone else.

### 8.17 Asking for the referral

At **day 90**, once the client has real data and has felt the benefit, show a single quiet in-app prompt: *"How likely are you to recommend Lucent to another office?"* — a 0–10 scale, one screen, dismissible.

- Score 9–10 → thank them, and ask one question: *"Would you be willing to be a reference for another office?"* Nothing more. No coupon, no gamification — those cheapen the brand.
- Score 0–6 → do not ask for anything. Ask what would improve it, and route it to you directly.

Show it once per year at most. This is how you build the testimonials and reference customers your sales strategy depends on, without ever making the product feel like it is selling to them.

---

## 9. Landlord portal (Level 3)

A landlord logs in and sees only the buildings they own — read-only, no editing anywhere.

**A landlord may own several buildings, and a building may have several owners.** Both directions must work. Ownership is a percentage share held in `building_owners`, and every financial figure a landlord sees is **multiplied by their share**. An heir with 25% of a building sees 25% of its income, 25% of its expenses, and a statement for their portion only. Never show a part-owner the full building's money.

**Two views, and the switch between them is the core of this portal:**

**Portfolio view (default landing)**
- Combined totals across every building they hold, share-adjusted
- Buildings listed as cards: name, units, occupancy, income this month, their share
- Combined income trend and outstanding rent
- One-click statement covering all buildings for a period

**Single-building view (click any card)**
- That building only: units, occupancy, income, expenses, their share
- Unit list: who is renting, at what rent, until when
- Expenses charged against the building
- Statement for that building alone
- A clear breadcrumb back to the portfolio

Also available:
- **Owner statements** — downloadable PDF per period, per building or combined, share-adjusted
- Documents the office has marked visible to owners
- Contact the office

Invite by email or phone. Magic-link login, no passwords.

**Ownership changes over time.** `building_owners` carries `started_at` and `ended_at` so a sale or inheritance transfer is recorded rather than overwritten. Statements for a past period must use the shares that applied *during that period*, not today's shares. Get this right — it is the kind of bug that produces a wrong number in front of a landlord and costs your client their client.

**Setup:** ownership shares are captured when a building is created and are editable afterwards by Owner and Manager roles. Validate that active shares sum to 100% and block saving if they do not.

---

## 10. Tenant portal (Level 4)

Deliberately minimal. A tenant logs in and sees only:

- Their unit and contract, with days remaining
- Rent schedule: paid, due, overdue
- Payment history with downloadable receipts
- Utility bills
- Their documents (contract copy, receipts)
- **Raise a maintenance request** with photos
- **Pay online** — only if the organisation has enabled a payment gateway
- Contact the office

No visibility of any other tenant, unit, building, or financial data. Magic-link login.

---

## 11. Platform admin app (Level 1)

Separate surface at `admin.lucentsuite.com`. Not reachable from any customer UI.

**Organisation management:** create, suspend, reactivate. **Enable or disable individual products per organisation** — this is how you switch on a second product for an existing client in one click. View quantities, activity, last login. Impersonate a client user for support — logged loudly in the audit trail.

**Subscription and billing — Lucent's own pricing:**

- **650 baisa per unit per month** (≈ $1.69 USD), no minimum
- **Annual: 542 baisa per unit** (equivalent to 2 months free), paid upfront
- Unit count captured automatically on the **1st of each month** into `unit_count_snapshots`
- **Mid-term unit increases:** prorate at the annual rate (542) from the date added to the existing renewal date, so all terms expire together. Only invoice mid-term if the increase exceeds **10 units or 20 OMR** — chasing smaller amounts costs more in goodwill and fees than it earns.
- **Unit decreases:** no refund; credit applied at renewal
- **Failed payment:** 14-day grace period with escalating reminders on days 0, 3, 7, and a manual call flag on day 10. At day 14 the organisation drops to **read-only mode** — data fully visible, nothing editable. Never lock out. Never delete.
- **Cancellation:** access continues to the end of the paid term; full export always available; data retained 90 days then deleted with prior warning. Full refund if cancelled within the first 30 days.

**Invoice generation:** numbered, PDF, on Lucent letterhead, in the client's language, emailed automatically 30 days before the renewal date.

**Metrics:** MRR, ARR, total units under management, organisations by status, churn, and units-under-management growth. Units, not logos, is the number that matters — track it prominently.

---

## 12. Design direction

**Audience:** an office manager in Ruwi or Al Khuwair, 35–55, on a laptop, often Arabic-first, entering data for an hour at a time. Not a design enthusiast. Values speed and clarity over delight.

**Aesthetic:** calm, dense, professional — closer to a well-made banking tool than a startup landing page. This is software someone stares at all day. Restraint is correct, and quality shows in the precision of spacing and type rather than in decoration.

- **Type:** Inter or Geist for Latin, IBM Plex Sans Arabic for Arabic. **Tabular figures for all money and dates** — misaligned numerals in a financial table read as amateur work.
- **Density:** tables are the primary interface. Compact rows, clear column alignment, sticky headers, obvious sort and filter affordances. Do not spend vertical space on decorative padding.
- **Colour:** neutral greys carry the interface. The client's brand colour appears only in the sidebar, primary buttons, and active states. Status colours stay semantic and fixed.
- **Motion:** almost none. Fast transitions on menus and modals, nothing else. Animation in a data-entry tool is friction.
- **Empty states are instructions:** "No buildings yet — import from Excel or add your first building."
- **Errors say what happened and what to do.** Never "Something went wrong."
- **Copy:** active voice, sentence case, plain verbs. A button that says "Record payment" produces a toast that says "Payment recorded." Name things by what the user controls, never by how the system is built.

**Quality floor, unannounced:** responsive down to tablet, visible keyboard focus, reduced motion respected, every interactive element keyboard-reachable. Data tables must work well on a **1366×768** screen — that is what these offices actually use.

---

## 13. Performance — treat slowness as a bug, not a tradeoff

An office manager opens this system forty times a day. A screen that takes three seconds is a screen they come to resent, and slow software is the most common reason a small business quietly stops using a tool it paid for. Performance is a feature here, not an optimisation to do later.

### Budgets — measure against these, fail the build if exceeded

| Interaction | Target | Hard ceiling |
|---|---|---|
| Dashboard, full load | 800 ms | 1.5 s |
| Any list view (100 rows) | 400 ms | 800 ms |
| Global search, first results | 150 ms | 300 ms |
| Save a record | 250 ms | 500 ms |
| Bulk action, 50 cheques | 800 ms | 2 s |
| Page-to-page navigation | 200 ms | 400 ms |
| Excel export, 5,000 rows | 3 s | run async |

Measure on a mid-range laptop over a normal Omani broadband connection, not on your development machine against localhost.

### Database

- **Composite indexes matching real query shapes**, not single-column guesses: `cheques (org_id, status, due_date)`, `contracts (org_id, status, end_date)`, `units (org_id, status)`, `rent_charges (org_id, status, due_date)`, `payments (org_id, received_at DESC)`. Index every foreign key.
- **Partial indexes** for the hot filtered sets, e.g. `WHERE status IN ('pending','deposited')` on cheques — the dashboard only ever asks about open items.
- **Denormalised counters** maintained by trigger: `buildings.total_units`, `buildings.vacant_units`, `contracts.balance_baisa`. Never `COUNT(*)` across units on every dashboard load.
- **Materialised view or summary table for dashboard aggregates**, refreshed by scheduled job every 15 minutes, with the task queue read live. Stale-by-fifteen-minutes analytics is fine; a slow dashboard is not.
- **Cursor pagination** (keyset, on an indexed column) everywhere. Never `OFFSET` — it degrades badly once an org has 10,000 cheques.
- **No N+1 queries.** Fetch a list and its relations in one query with joins or a single `in` clause. Add a development-mode query counter that warns above a threshold per request.
- **Connection pooling** through Supabase's pooler. Serverless functions exhaust direct connections fast.
- **Log slow queries** above 200 ms in production and review them weekly.

### Application

- **Server components by default.** Fetch on the server; ship as little JavaScript as possible.
- **Stream the dashboard with Suspense per band** — the task queue renders while charts are still loading. Never block the whole page on the slowest query.
- **Cache the subdomain → organisation lookup** in edge middleware. It runs on every single request and must not hit the database each time.
- **TanStack Query with stale-while-revalidate**, so navigating back to a list shows cached rows instantly and refreshes behind them.
- **Optimistic updates** on bulk actions. Marking 20 cheques deposited should feel instant; reconcile with the server response.
- **Virtualise long tables** beyond ~100 rows. Never render 2,000 DOM rows.
- **Debounce search** at 200 ms and cancel in-flight requests.
- **Server-side filtering, sorting and pagination.** Never load a full dataset into the browser to filter it there.

### Assets and heavy work

- **Cheque and document images:** compress on upload, generate a thumbnail, and serve the thumbnail in lists. Full resolution loads only when opened. Use `next/image` with explicit dimensions.
- **Lazy-load heavy libraries.** Charting and PDF generation must not appear in the initial bundle — dynamic import only on the screens that use them.
- **Long-running work runs asynchronously:** large imports, full-account exports, and bulk PDF generation go to a background job with a progress indicator and an email when ready. Never block a request for more than a few seconds.
- **Bundle budget:** under 200 KB of JavaScript on first load for the dashboard. Check it in CI.

### Staying fast as clients grow

Multi-tenant systems get slow in a specific way: one large customer degrades the experience for everyone else. Guard against it explicitly.

- **Every query is scoped by `org_id` first**, and every index leads with `org_id`. A 5,000-unit client must never cause a table scan that slows a 40-unit client's dashboard.
- **Cap unbounded operations per request.** Exports, imports and bulk actions are chunked and rate-limited per organisation so one office running a 50,000-row export cannot starve the connection pool.
- **Background jobs are queued with per-org concurrency limits**, not fired all at once.
- **Watch p95, not average.** An average of 300 ms hides the one client whose dashboard takes four seconds — and that client is usually your largest and most valuable.
- **Alert on regression.** If any endpoint's p95 crosses its ceiling in §13, it is a defect to fix that week, not a backlog item.

### Proving it

- Seed a **stress organisation** with 5,000 units, 20,000 contracts and 100,000 cheques, and test every screen against it. A system that is fast with the 140-unit demo data and slow with a real large client is a system that fails exactly when you win your best customer.
- Add basic performance monitoring from day one — Vercel Analytics plus slow-query logging. You cannot fix what you are not measuring.

---

## 14. Non-negotiable engineering rules

1. **RLS on every table**, with isolation tests proving cross-org, cross-tenant, and cross-owner separation.
2. **Money as integers in baisa.** Never floats. Never client-side rounding.
3. **Every user-facing string through i18n.** No exceptions, including emails and PDFs.
4. **CSS logical properties everywhere.** RTL must work with zero per-direction overrides.
5. **Zod schemas shared** between client and server; validate on both.
6. **Audit log on every create, update, delete** of contracts, cheques, payments, and expenses. These offices handle other people's money and will need to prove what happened.
7. **Soft deletes** on all financial entities. Never lose history.
8. **Server components by default;** client components only where interactivity demands it.
9. **No secrets in client code.** The Supabase service role key never leaves the server. Gateway secret keys are envelope-encrypted at rest, write-only from the UI, and never returned to the browser.
10. **Sequential numbering** for receipts, contracts, and invoices must be race-safe — use a database sequence or row lock, never a client-side counter.
11. **Scheduled jobs** (contract status transitions, unit snapshots, notification digests, invoice generation) run as Supabase cron or Vercel cron, and are idempotent.
12. **Performance budgets in §13 are requirements, not aspirations.** A screen that exceeds its ceiling is a defect and is fixed before the next module starts.
13. **Seed script** producing a realistic Omani demo organisation: 6 buildings, 140 units, Arabic and English names, real-looking Omani addresses, contracts at every stage, cheques in every status, some bounced and replaced. You will demo from this constantly — make it convincing.

---

## 15. Security requirements beyond payments

This system holds identity documents, financial records, and other people's money. Build to a standard you would be comfortable defending.

- **Authentication:** magic-link or OTP for portal users; email and password with optional TOTP for staff. Enforce 2FA on the org Owner role and on all platform admins.
- **Sessions:** short-lived access tokens with refresh rotation. Invalidate all sessions on password change or role change.
- **Authorisation:** every server action re-checks the caller's org, role, and entity ownership. Never trust an `org_id` supplied by the client — always derive it from the session.
- **File uploads:** validate MIME type by content inspection, not extension. Cap file size. Strip EXIF from images. Serve documents through short-lived signed URLs only — never a public bucket. Storage RLS scoped by `org_id`.
- **PII:** civil ID, passport number, and bank details are encrypted at rest. Redact them from logs. Only Owner and Manager roles may view full values; Staff see masked.
- **Input:** Zod validation on every server entry point. Parameterised queries only. Sanitise anything rendered as HTML.
- **Headers:** strict CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`. No inline scripts.
- **Rate limiting:** on login, magic-link requests, password reset, exports, and all webhook endpoints.
- **Impersonation:** platform admin support access requires a stated reason, is time-boxed, is written to the audit log, and notifies the organisation owner by email.
- **Backups:** Supabase point-in-time recovery enabled. Test a restore before the first paying customer, not after.
- **Dependencies:** automated vulnerability scanning; no unmaintained packages in the payment or auth paths.
- **Secrets:** never in the repository. Rotate anything that touches production if it is ever exposed.
- **Data residency:** choose a Supabase region appropriate for Gulf customers and be able to state where data lives — GCC buyers ask.

---

## 16. Build order

One phase, but a strict sequence. Do not move on until the current step works.

1. **Foundation** — scaffold, complete schema, all RLS policies, isolation tests passing, seed script, subdomain resolution, `/property` path routing, auth with per-product roles, product switcher in the sidebar
2. **Core property data** — owners, buildings, units, tenants, with import and export. Unit page (§8.4.2) here; building floor plan (§8.4.1) after the dashboard, once status data is real.
3. **Contracts** — with automatic rent-charge and cheque schedule generation
4. **Cheques** — list, calendar, bulk actions, bounce flow, image capture
5. **Payments and receipts** — all methods, numbered PDF receipts
6. **Dashboard** — KPI strip, task queue, analytics, upcoming — wired to real data
6b. **Global search**, team/account settings, and the **first-run onboarding wizard** (§8.14) — build it once branding exists, since the theme-change moment depends on it
7. **Bilingual and white-labeling** — full RTL pass, theming, tested in Arabic end to end
8. **Tenant portal**
9. **Landlord portal**
10. **Utilities, expenses, maintenance**
11. **Reports and PDF generation** — including the shareable-artifact standard in §8.15
12. **Notifications**, interaction polish (§8.16), and the day-90 referral prompt (§8.17)
13. **Platform admin and subscription billing**
14. **Payment gateway layer** — the `PaymentProvider` interface, the Thawani adapter, then Tap. Last, because it is optional per client and nobody asked for it

**After step 7 you have a demoable, sellable product.** Show it to real offices then, not after step 14.

---

## 17. How to work

Build the schema and RLS policies **completely**, with isolation tests passing, before writing a single UI component. Getting multi-tenancy wrong later means rewriting everything.

Then work vertically — schema, API, UI, tests, one module at a time — rather than all schemas followed by all UIs. Each module should be genuinely usable when you finish it.

Ask before making architectural decisions not covered here. **Do not add features that are not in this document.** Scope creep is the primary risk to this project shipping.

**First deliverable:** project scaffold, complete schema, RLS policies, passing isolation tests, seed script, and a working login that resolves the organisation from its subdomain.
