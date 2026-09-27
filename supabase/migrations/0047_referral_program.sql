-- 0047_referral_program.sql
--
-- THE REFERRAL PROGRAMME, the admin notification centre, and the settlement
-- record every commission is calculated from (PayPal arrives with it).
--
-- ── the offer (founder, 2026-09-27) ─────────────────────────────────────────
--
-- 20% of the referred client's first-year subscription, capped at 50 OMR.
-- Annual subscriptions only. Payable one month after the client's annual
-- payment clears. Calculated on the NET amount that reached Lucent — after the
-- processor's fee and any currency conversion. No self-referrals. Lucent may
-- void a commission for fraud, duplication, cancellation or charge-back. Every
-- state change is written to a trail.
--
-- ── the shape ───────────────────────────────────────────────────────────────
--
--   affiliates              one per partner account (an auth user who signed up
--                           at partners.<root>), with their unique code
--   affiliate_clicks        one per counted visit to lucentsuite.com/?ref=CODE
--   affiliate_referrals     one per client who reached checkout with a code —
--                           created the moment it happens ("everything live")
--   affiliate_commissions   at most one per referral: the 20% of the first
--                           paid ANNUAL invoice, pending → eligible → paid, or void
--   affiliate_payouts       what Lucent actually transferred, and how
--   affiliate_events        THE TRAIL: every state change in the programme
--   admin_notifications     Lucent's own notification centre (and email queue)
--   subscription_settlements  what actually reached Lucent for an invoice: the
--                           gateway, its reference, the net after fees, and —
--                           for PayPal, which settles in USD — the USD figures
--
-- None of these carries a column named org_id, deliberately: in this schema's
-- census an org_id makes a row an OFFICE's data, readable by that office. Every
-- row here is Lucent's own — about a partner, a visit, a payout, a fee — and no
-- office may read any of it. The one column that names an office is
-- affiliate_referrals.referred_org_id.
--
-- ── who reaches what ────────────────────────────────────────────────────────
--
-- No client role holds a grant on any table here. Every read and write goes
-- through a SECURITY DEFINER function that decides who is asking:
--   • the service role (Lucent's servers): registering a partner, counting a
--     click, attaching a checkout, promoting commissions, recording settlements
--   • a partner (authenticated, found by auth.uid()): their own dashboard —
--     MASKED: a client appears as a first name and an office name, never an
--     email, a phone, a unit count or an invoice value — and their own bank
--     and profile details
--   • a platform admin (app.is_platform_admin(), and aal2 for every mutation):
--     the full picture, and approve / void / set-net / record-payout, each with
--     a reason that goes into the trail
--
-- Idempotent: create-if-not-exists everywhere, drop-if-exists before every
-- policy and trigger, revoke-before-grant. Ends with the security self-check.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. checkout_requests learns the referral and the payment order
-- ═══════════════════════════════════════════════════════════════════════════
--
-- referral_code / referral_source: what the visitor arrived with — the link's
-- cookie ('link') or a code typed at signup ('code'). The trusted attachment
-- is made server-to-server (affiliate_attach_checkout below); these columns
-- are the fallback the provisioning trigger reads if that call never landed.
-- A visitor can only ever attribute THEIR OWN request this way, which is what
-- typing a code already does.
--
-- payment_provider / payment_order_id: the PayPal order a request is being
-- paid through, so the hourly sweep can finish a payment whose return trip
-- was lost. The sweep trusts nothing here: it fetches the order from PayPal
-- under Lucent's own credentials and provisions only when the order's
-- custom_id names THIS request.
alter table public.checkout_requests add column if not exists referral_code text;
alter table public.checkout_requests add column if not exists referral_source text;
alter table public.checkout_requests add column if not exists payment_provider text;
alter table public.checkout_requests add column if not exists payment_order_id text;

alter table public.checkout_requests drop constraint if exists checkout_requests_referral_code_check;
alter table public.checkout_requests add constraint checkout_requests_referral_code_check
  check (referral_code is null or referral_code ~ '^[A-Z0-9]{6,12}$');
alter table public.checkout_requests drop constraint if exists checkout_requests_referral_source_check;
alter table public.checkout_requests add constraint checkout_requests_referral_source_check
  check (referral_source is null or referral_source in ('link', 'code'));
alter table public.checkout_requests drop constraint if exists checkout_requests_payment_provider_check;
alter table public.checkout_requests add constraint checkout_requests_payment_provider_check
  check (payment_provider is null or payment_provider in ('tap', 'paypal'));
alter table public.checkout_requests drop constraint if exists checkout_requests_payment_order_id_check;
alter table public.checkout_requests add constraint checkout_requests_payment_order_id_check
  check (payment_order_id is null or payment_order_id ~ '^[A-Za-z0-9_-]{6,64}$');

-- The anon INSERT grant, re-issued with the four new columns. Column-named as
-- always; status and created_at stay the defaults' alone.
grant insert (
  id, requested_slug, office_name, contact_name, email, phone, plan_cycle, units, locale,
  referral_code, referral_source, payment_provider, payment_order_id
) on public.checkout_requests to anon;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. subscription_settlements — what actually reached Lucent
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One row per paid subscription invoice whose payment the gateway itemised.
-- net_baisa is the figure a commission is calculated on. PayPal settles in USD
-- and reports its fee exactly, so a PayPal row carries the USD gross and net
-- (settlement_*_minor, cents) and net_baisa is the net converted at the OMR
-- peg. Tap reports no per-charge fee, so a Tap row's net is the app's estimate
-- from Lucent's Tap pricing (net_is_estimate), which the admin can correct on
-- the commission before paying it. An invoice with NO settlement row (a bank
-- transfer an admin marked paid) is taken at face value: no processor, no fee.
--
-- Lucent's alone — an office never learns what its payment cost Lucent to take.
create table if not exists public.subscription_settlements (
  invoice_id             uuid primary key references public.subscription_invoices(id) on delete cascade,
  provider               text not null check (provider in ('tap', 'paypal', 'bank_transfer', 'other')),
  reference              text,
  gross_baisa            bigint not null check (gross_baisa >= 0),
  net_baisa              bigint not null check (net_baisa >= 0),
  net_is_estimate        boolean not null default false,
  settlement_currency    text not null default 'OMR' check (settlement_currency ~ '^[A-Z]{3}$'),
  settlement_gross_minor bigint check (settlement_gross_minor is null or settlement_gross_minor >= 0),
  settlement_net_minor   bigint check (settlement_net_minor is null or settlement_net_minor >= 0),
  recorded_at            timestamptz not null default now()
);

revoke all on public.subscription_settlements from anon, authenticated;
alter table public.subscription_settlements enable row level security;
alter table public.subscription_settlements force row level security;
grant all on public.subscription_settlements to service_role;

drop policy if exists subscription_settlements_admin_select on public.subscription_settlements;
create policy subscription_settlements_admin_select on public.subscription_settlements
  for select to authenticated
  using (app.is_platform_admin());

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The programme's tables
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.affiliates (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null unique references auth.users(id) on delete cascade,
  code               text not null unique check (code ~ '^[A-Z0-9]{6,12}$'),
  full_name          text not null check (char_length(btrim(full_name)) between 2 and 120),
  email              text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone              text not null check (phone ~ '^\+[0-9]{8,15}$'),
  id_number          text not null check (id_number ~ '^[A-Za-z0-9]{5,20}$'),
  bank_name          text not null check (char_length(btrim(bank_name)) between 2 and 80),
  iban               text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$'),
  status             text not null default 'active' check (status in ('active', 'suspended')),
  email_verified_at  timestamptz,
  terms_accepted_at  timestamptz not null default now(),
  locale             text not null default 'en' check (locale in ('en', 'ar')),
  signup_ip_hash     text,
  signup_device      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table if not exists public.affiliate_clicks (
  id            bigint generated always as identity primary key,
  affiliate_id  uuid not null references public.affiliates(id) on delete cascade,
  created_at    timestamptz not null default now(),
  ip_hash       text,
  visitor_id    text,
  landing_path  text,
  referrer_host text
);
create index if not exists affiliate_clicks_affiliate_idx on public.affiliate_clicks (affiliate_id, created_at);
create index if not exists affiliate_clicks_ip_idx on public.affiliate_clicks (ip_hash, created_at);

create table if not exists public.affiliate_referrals (
  id                  uuid primary key default gen_random_uuid(),
  affiliate_id        uuid not null references public.affiliates(id) on delete cascade,
  checkout_request_id uuid unique references public.checkout_requests(id) on delete set null,
  referred_org_id     uuid unique references public.organizations(id) on delete set null,
  source              text not null check (source in ('link', 'code')),
  touched_at          timestamptz,
  -- The prospect as they typed themselves at checkout. Lucent reads these to
  -- catch a self-referral and to keep one referral per client; the partner
  -- NEVER does — their dashboard shows contact_first_name and office_name.
  prospect_email      text,
  prospect_phone      text,
  contact_first_name  text,
  office_name         text,
  ip_hash             text,
  visitor_id          text,
  flags               text[] not null default '{}',
  status              text not null default 'signed_up'
                        check (status in ('signed_up', 'subscribed', 'converted', 'void')),
  void_reason         text,
  signed_up_at        timestamptz not null default now(),
  subscribed_at       timestamptz,
  converted_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists affiliate_referrals_affiliate_idx on public.affiliate_referrals (affiliate_id, signed_up_at);
create index if not exists affiliate_referrals_email_idx on public.affiliate_referrals (lower(prospect_email));

create table if not exists public.affiliate_payouts (
  id            uuid primary key default gen_random_uuid(),
  affiliate_id  uuid not null references public.affiliates(id) on delete cascade,
  amount_baisa  bigint not null check (amount_baisa > 0),
  method        text not null check (method in ('bank_transfer', 'cash', 'other')),
  reference     text,
  note          text,
  paid_at       timestamptz not null default now(),
  recorded_by   uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists affiliate_payouts_affiliate_idx on public.affiliate_payouts (affiliate_id, paid_at);

create table if not exists public.affiliate_commissions (
  id                 uuid primary key default gen_random_uuid(),
  referral_id        uuid not null unique references public.affiliate_referrals(id) on delete cascade,
  affiliate_id       uuid not null references public.affiliates(id) on delete cascade,
  invoice_id         uuid references public.subscription_invoices(id) on delete set null,
  gross_baisa        bigint not null check (gross_baisa >= 0),
  net_baisa          bigint not null check (net_baisa >= 0),
  net_is_estimate    boolean not null default false,
  net_overridden     boolean not null default false,
  rate_bps           integer not null check (rate_bps between 0 and 10000),
  cap_baisa          bigint not null check (cap_baisa >= 0),
  amount_baisa       bigint not null check (amount_baisa >= 0),
  status             text not null default 'pending'
                       check (status in ('pending', 'eligible', 'paid', 'void')),
  payment_cleared_at timestamptz not null,
  eligible_at        timestamptz not null,
  approved_at        timestamptz,
  paid_at            timestamptz,
  payout_id          uuid references public.affiliate_payouts(id) on delete set null,
  void_reason        text,
  voided_at          timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists affiliate_commissions_affiliate_idx on public.affiliate_commissions (affiliate_id, status);
create index if not exists affiliate_commissions_due_idx on public.affiliate_commissions (status, eligible_at);

-- THE TRAIL. Append-only: no function updates or deletes it, and no client
-- role holds any grant on it.
create table if not exists public.affiliate_events (
  id            bigint generated always as identity primary key,
  affiliate_id  uuid references public.affiliates(id) on delete cascade,
  subject_type  text not null check (subject_type in ('affiliate', 'referral', 'commission', 'payout')),
  subject_id    uuid,
  action        text not null,
  actor_id      uuid references auth.users(id) on delete set null,
  reason        text,
  before_json   jsonb,
  after_json    jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists affiliate_events_affiliate_idx on public.affiliate_events (affiliate_id, created_at);

-- Lucent's notification centre: what the founder should know about, in the
-- admin surface AND by email (emailed_at is the email queue's stamp).
create table if not exists public.admin_notifications (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in (
                'affiliate_signup', 'referral_signup', 'referral_converted',
                'commission_eligible', 'affiliate_suspicious', 'payout_recorded')),
  title_en    text not null,
  title_ar    text not null,
  body_en     text,
  body_ar     text,
  link        text check (link is null or link ~ '^/admin(/|$)'),
  dedupe_key  text unique,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  emailed_at  timestamptz
);
create index if not exists admin_notifications_recent_idx on public.admin_notifications (created_at desc);
create index if not exists admin_notifications_unsent_idx on public.admin_notifications (created_at) where emailed_at is null;

-- The same four lines for every table above: nothing for a client role, all of
-- it for the service role, forced row security, and ONE policy — Lucent's
-- admin may look — which grants nothing on its own (there is no client grant
-- for it to open), so every read still goes through the functions below.
do $do$
declare
  v_table text;
begin
  foreach v_table in array array[
    'affiliates', 'affiliate_clicks', 'affiliate_referrals', 'affiliate_payouts',
    'affiliate_commissions', 'affiliate_events', 'admin_notifications'
  ] loop
    execute format('revoke all on public.%I from anon, authenticated', v_table);
    execute format('alter table public.%I enable row level security', v_table);
    execute format('alter table public.%I force row level security', v_table);
    execute format('grant all on public.%I to service_role', v_table);
    execute format('drop policy if exists %I on public.%I', v_table || '_admin_select', v_table);
    execute format(
      'create policy %I on public.%I for select to authenticated using (app.is_platform_admin())',
      v_table || '_admin_select', v_table
    );
  end loop;
end
$do$;

drop trigger if exists affiliates_touch_updated_at on public.affiliates;
create trigger affiliates_touch_updated_at before update on public.affiliates
  for each row execute function public.touch_updated_at();
drop trigger if exists affiliate_referrals_touch_updated_at on public.affiliate_referrals;
create trigger affiliate_referrals_touch_updated_at before update on public.affiliate_referrals
  for each row execute function public.touch_updated_at();
drop trigger if exists affiliate_commissions_touch_updated_at on public.affiliate_commissions;
create trigger affiliate_commissions_touch_updated_at before update on public.affiliate_commissions
  for each row execute function public.touch_updated_at();

-- ═══════════════════════════════════════════════════════════════════════════
--  4. The programme's constants and small helpers
-- ═══════════════════════════════════════════════════════════════════════════

-- The offer, in one place each. Changing a number here changes every
-- commission calculated from now on; commissions already written keep the
-- rate and cap they were written with (both are stored on the row).
create or replace function app.affiliate_rate_bps() returns integer
language sql immutable set search_path = public, pg_temp
as $fn$ select 2000 $fn$;

create or replace function app.affiliate_cap_baisa() returns bigint
language sql immutable set search_path = public, pg_temp
as $fn$ select 50000::bigint $fn$;

create or replace function app.affiliate_hold() returns interval
language sql immutable set search_path = public, pg_temp
as $fn$ select interval '1 month' $fn$;

-- min(20% of net, 50 OMR), in whole baisa, rounding half up.
create or replace function app.affiliate_commission_baisa(p_net bigint) returns bigint
language sql immutable set search_path = public, pg_temp
as $fn$
  select least(
    floor((greatest(coalesce(p_net, 0), 0) * app.affiliate_rate_bps() + 5000) / 10000)::bigint,
    app.affiliate_cap_baisa()
  )
$fn$;

revoke all on function app.affiliate_rate_bps() from public, anon;
revoke all on function app.affiliate_cap_baisa() from public, anon;
revoke all on function app.affiliate_hold() from public, anon;
revoke all on function app.affiliate_commission_baisa(bigint) from public, anon;
grant execute on function app.affiliate_rate_bps() to authenticated, service_role;
grant execute on function app.affiliate_cap_baisa() to authenticated, service_role;
grant execute on function app.affiliate_hold() to authenticated, service_role;
grant execute on function app.affiliate_commission_baisa(bigint) to authenticated, service_role;

-- A partner's code: eight characters from an alphabet with no look-alikes
-- (no 0/O, no 1/I/L), so it survives being read aloud over WhatsApp.
create or replace function app.affiliate_new_code() returns text
language plpgsql volatile set search_path = public, pg_temp
as $fn$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.affiliates where code = v_code);
  end loop;
  return v_code;
end
$fn$;

revoke all on function app.affiliate_new_code() from public, anon, authenticated;

-- One line in the trail. The actor is whoever holds the session (a platform
-- admin), or nobody (a server job).
create or replace function app.affiliate_log(
  p_affiliate uuid, p_subject_type text, p_subject_id uuid, p_action text,
  p_reason text, p_before jsonb, p_after jsonb
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is not null and not exists (select 1 from auth.users where id = v_actor) then
    v_actor := null;
  end if;
  insert into public.affiliate_events
    (affiliate_id, subject_type, subject_id, action, actor_id, reason, before_json, after_json)
  values
    (p_affiliate, p_subject_type, p_subject_id, p_action, v_actor,
     nullif(btrim(coalesce(p_reason, '')), ''), p_before, p_after);
end
$fn$;

revoke all on function app.affiliate_log(uuid, text, uuid, text, text, jsonb, jsonb)
  from public, anon, authenticated;

-- One notification for Lucent. A dedupe key makes a repeated event a no-op.
create or replace function app.notify_admin(
  p_kind text, p_title_en text, p_title_ar text, p_body_en text, p_body_ar text,
  p_link text, p_dedupe text
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
begin
  insert into public.admin_notifications
    (kind, title_en, title_ar, body_en, body_ar, link, dedupe_key)
  values
    (p_kind, p_title_en, p_title_ar, p_body_en, p_body_ar, p_link, p_dedupe)
  on conflict (dedupe_key) do nothing;
end
$fn$;

revoke all on function app.notify_admin(text, text, text, text, text, text, text)
  from public, anon, authenticated;

-- A phone number reduced to its digits, so +968 9123 4567 and 0096891234567
-- compare equal when looking for a self-referral.
create or replace function app.phone_digits(p_phone text) returns text
language sql immutable set search_path = public, pg_temp
as $fn$
  select right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 8)
$fn$;

revoke all on function app.phone_digits(text) from public, anon;
grant execute on function app.phone_digits(text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. The service role's doors: partners, clicks, checkouts, settlements
-- ═══════════════════════════════════════════════════════════════════════════

-- A new partner account. The app has already created the auth user (and will
-- send the verification email); this writes the partner, mints the code,
-- files the trail line, tells Lucent, and looks for the signup-farm pattern:
-- other partner accounts from the same network or device this week.
create or replace function public.affiliate_register(
  p_user uuid, p_full_name text, p_email text, p_phone text, p_id_number text,
  p_bank_name text, p_iban text, p_locale text, p_ip_hash text, p_device text
) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_id   uuid;
  v_code text;
  v_twins integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'partner accounts are created by Lucent''s server' using errcode = 'insufficient_privilege';
  end if;

  select id, code into v_id, v_code from public.affiliates where user_id = p_user;
  if v_id is not null then
    return jsonb_build_object('affiliate_id', v_id, 'code', v_code, 'already', true);
  end if;

  v_code := app.affiliate_new_code();
  insert into public.affiliates
    (user_id, code, full_name, email, phone, id_number, bank_name, iban, locale,
     signup_ip_hash, signup_device)
  values
    (p_user, v_code, btrim(p_full_name), lower(btrim(p_email)), btrim(p_phone),
     upper(regexp_replace(coalesce(p_id_number, ''), '\s', '', 'g')), btrim(p_bank_name),
     upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g')),
     case when p_locale = 'ar' then 'ar' else 'en' end,
     nullif(btrim(coalesce(p_ip_hash, '')), ''), nullif(btrim(coalesce(p_device, '')), ''))
  returning id into v_id;

  perform app.affiliate_log(v_id, 'affiliate', v_id, 'affiliate.registered', null, null,
    jsonb_build_object('code', v_code, 'name', btrim(p_full_name)));

  perform app.notify_admin('affiliate_signup',
    'New partner: ' || btrim(p_full_name),
    'شريك جديد: ' || btrim(p_full_name),
    'Code ' || v_code || ' · ' || lower(btrim(p_email)),
    'الرمز ' || v_code || ' · ' || lower(btrim(p_email)),
    '/admin/affiliates/' || v_id, 'affiliate_signup:' || v_id);

  select count(*) into v_twins
    from public.affiliates a
   where a.id <> v_id
     and a.created_at > now() - interval '7 days'
     and ((p_ip_hash is not null and a.signup_ip_hash = p_ip_hash)
       or (p_device is not null and a.signup_device = p_device));
  if v_twins > 0 then
    perform app.notify_admin('affiliate_suspicious',
      'Several partner signups from one network or device',
      'عدة حسابات شركاء من شبكة أو جهاز واحد',
      btrim(p_full_name) || ' is the ' || (v_twins + 1) || 'th partner account from the same network or device this week.',
      btrim(p_full_name) || ' هو الحساب رقم ' || (v_twins + 1) || ' من الشبكة أو الجهاز نفسه هذا الأسبوع.',
      '/admin/affiliates/' || v_id, 'affiliate_twins:' || v_id);
  end if;

  return jsonb_build_object('affiliate_id', v_id, 'code', v_code, 'already', false);
end
$fn$;

revoke all on function public.affiliate_register(uuid, text, text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.affiliate_register(uuid, text, text, text, text, text, text, text, text, text)
  to service_role;

create or replace function public.affiliate_mark_verified(p_user uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'verification is recorded by Lucent''s server' using errcode = 'insufficient_privilege';
  end if;
  update public.affiliates
     set email_verified_at = now()
   where user_id = p_user and email_verified_at is null
  returning id into v_id;
  if v_id is not null then
    perform app.affiliate_log(v_id, 'affiliate', v_id, 'affiliate.email_verified', null, null, null);
  end if;
end
$fn$;

revoke all on function public.affiliate_mark_verified(uuid) from public, anon, authenticated;
grant execute on function public.affiliate_mark_verified(uuid) to service_role;

-- Count a visit to ?ref=CODE — at most once per network or device per code
-- every thirty minutes, and never more than sixty from one network an hour,
-- so a reload loop or a bot cannot inflate a partner's clicks.
create or replace function public.affiliate_record_click(
  p_code text, p_ip_hash text, p_visitor text, p_landing text, p_referrer text
) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_aff uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'clicks are counted by Lucent''s server' using errcode = 'insufficient_privilege';
  end if;

  select id into v_aff from public.affiliates
   where code = upper(btrim(coalesce(p_code, ''))) and status = 'active';
  if v_aff is null then
    return false;
  end if;

  if exists (
    select 1 from public.affiliate_clicks c
     where c.affiliate_id = v_aff
       and c.created_at > now() - interval '30 minutes'
       and ((p_ip_hash is not null and c.ip_hash = p_ip_hash)
         or (p_visitor is not null and c.visitor_id = p_visitor))
  ) then
    return false;
  end if;

  if p_ip_hash is not null and (
    select count(*) from public.affiliate_clicks c
     where c.ip_hash = p_ip_hash and c.created_at > now() - interval '1 hour'
  ) >= 60 then
    return false;
  end if;

  insert into public.affiliate_clicks (affiliate_id, ip_hash, visitor_id, landing_path, referrer_host)
  values (v_aff, nullif(p_ip_hash, ''), nullif(p_visitor, ''), left(p_landing, 300), left(p_referrer, 200));
  return true;
end
$fn$;

revoke all on function public.affiliate_record_click(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.affiliate_record_click(text, text, text, text, text) to service_role;

-- A checkout reached the payment step with a partner's code: the referral
-- exists from this moment, and the partner sees it on their next refresh.
--
-- Self-referral: the prospect's email or phone is the partner's own → the
-- referral is recorded VOID (so Lucent sees the attempt) and Lucent is told.
-- Same network or device as the partner's own signup → recorded, flagged, and
-- Lucent is told. A burst of signups from one network for one partner → told.
-- One referral per client per partner: a retried checkout re-points the
-- existing referral at the new request instead of counting the client twice.
-- The body, callable only by its owner: the service-role door below and the
-- provisioning trigger (for a request whose server-to-server attach never
-- landed) both come through here, so there is one set of rules, not two.
create or replace function app.affiliate_attach(
  p_request uuid, p_code text, p_source text, p_touched_at timestamptz,
  p_ip_hash text, p_visitor text
) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_req    public.checkout_requests;
  v_aff    public.affiliates;
  v_ref    public.affiliate_referrals;
  v_flags  text[] := '{}';
  v_self   boolean;
  v_first  text;
  v_burst  integer;
begin
  select * into v_req from public.checkout_requests where id = p_request;
  if v_req.id is null then
    return jsonb_build_object('attached', false, 'reason', 'no_request');
  end if;

  select * into v_aff from public.affiliates
   where code = upper(btrim(coalesce(p_code, ''))) and status = 'active';
  if v_aff.id is null then
    return jsonb_build_object('attached', false, 'reason', 'unknown_code');
  end if;

  select * into v_ref from public.affiliate_referrals where checkout_request_id = p_request;
  if v_ref.id is not null then
    return jsonb_build_object('attached', true, 'referral_id', v_ref.id, 'already', true);
  end if;

  v_first := nullif(split_part(btrim(coalesce(v_req.contact_name, '')), ' ', 1), '');
  v_self := lower(btrim(coalesce(v_req.email, ''))) = v_aff.email
         or (v_req.phone is not null and app.phone_digits(v_req.phone) = app.phone_digits(v_aff.phone));

  if p_ip_hash is not null and p_ip_hash = v_aff.signup_ip_hash then
    v_flags := array_append(v_flags, 'same_network');
  end if;
  if p_visitor is not null and p_visitor = v_aff.signup_device then
    v_flags := array_append(v_flags, 'same_device');
  end if;
  if v_self then
    v_flags := array_append(v_flags, 'self_referral');
  end if;

  -- The same client coming back through checkout for the same partner.
  select * into v_ref from public.affiliate_referrals r
   where r.affiliate_id = v_aff.id
     and r.referred_org_id is null
     and r.status = 'signed_up'
     and lower(r.prospect_email) = lower(btrim(coalesce(v_req.email, '')))
   order by r.signed_up_at
   limit 1;

  if v_ref.id is not null and not v_self then
    update public.affiliate_referrals
       set checkout_request_id = p_request,
           office_name = coalesce(nullif(btrim(v_req.office_name), ''), office_name),
           contact_first_name = coalesce(v_first, contact_first_name),
           flags = (select array(select distinct unnest(flags || v_flags)))
     where id = v_ref.id;
    perform app.affiliate_log(v_aff.id, 'referral', v_ref.id, 'referral.retried_checkout', null, null,
      jsonb_build_object('checkout_request_id', p_request));
    return jsonb_build_object('attached', true, 'referral_id', v_ref.id, 'already', true);
  end if;

  insert into public.affiliate_referrals
    (affiliate_id, checkout_request_id, source, touched_at, prospect_email, prospect_phone,
     contact_first_name, office_name, ip_hash, visitor_id, flags, status, void_reason)
  values
    (v_aff.id, p_request, case when p_source = 'code' then 'code' else 'link' end,
     p_touched_at, lower(btrim(coalesce(v_req.email, ''))), v_req.phone, v_first,
     nullif(btrim(coalesce(v_req.office_name, '')), ''), nullif(p_ip_hash, ''), nullif(p_visitor, ''),
     v_flags,
     case when v_self then 'void' else 'signed_up' end,
     case when v_self then 'self_referral' else null end)
  returning * into v_ref;

  perform app.affiliate_log(v_aff.id, 'referral', v_ref.id,
    case when v_self then 'referral.voided_self_referral' else 'referral.signed_up' end,
    null, null, jsonb_build_object('source', v_ref.source, 'flags', v_flags));

  if v_self then
    perform app.notify_admin('affiliate_suspicious',
      'Self-referral blocked: ' || v_aff.full_name,
      'تم منع إحالة ذاتية: ' || v_aff.full_name,
      'A checkout used code ' || v_aff.code || ' with the partner''s own email or phone. It was recorded as void.',
      'استُخدم الرمز ' || v_aff.code || ' في طلب اشتراك ببريد الشريك أو هاتفه. سُجّلت الإحالة ملغاة.',
      '/admin/affiliates/' || v_aff.id, 'self_referral:' || v_ref.id);
    return jsonb_build_object('attached', true, 'referral_id', v_ref.id, 'void', true);
  end if;

  perform app.notify_admin('referral_signup',
    'New referral for ' || v_aff.full_name,
    'إحالة جديدة لـ ' || v_aff.full_name,
    coalesce(v_ref.office_name, 'An office') || ' reached checkout with code ' || v_aff.code || '.',
    coalesce(v_ref.office_name, 'مكتب') || ' وصل إلى الدفع بالرمز ' || v_aff.code || '.',
    '/admin/affiliates/' || v_aff.id, 'referral_signup:' || v_ref.id);

  if array_length(v_flags, 1) > 0 then
    perform app.notify_admin('affiliate_suspicious',
      'Referral from the partner''s own network or device',
      'إحالة من شبكة الشريك أو جهازه',
      v_aff.full_name || ' (' || v_aff.code || '): ' || array_to_string(v_flags, ', ') || '.',
      v_aff.full_name || ' (' || v_aff.code || '): ' || array_to_string(v_flags, '، ') || '.',
      '/admin/affiliates/' || v_aff.id, 'referral_flags:' || v_ref.id);
  end if;

  if p_ip_hash is not null then
    select count(*) into v_burst
      from public.affiliate_referrals r
     where r.affiliate_id = v_aff.id
       and r.ip_hash = p_ip_hash
       and r.signed_up_at > now() - interval '24 hours';
    if v_burst >= 3 then
      perform app.notify_admin('affiliate_suspicious',
        'Several referral signups from one network',
        'عدة إحالات من شبكة واحدة',
        v_aff.full_name || ' (' || v_aff.code || ') has ' || v_burst || ' referral signups from one network in 24 hours.',
        v_aff.full_name || ' (' || v_aff.code || ') لديه ' || v_burst || ' إحالات من شبكة واحدة خلال 24 ساعة.',
        '/admin/affiliates/' || v_aff.id,
        'referral_burst:' || v_aff.id || ':' || to_char(now(), 'YYYY-MM-DD'));
    end if;
  end if;

  return jsonb_build_object('attached', true, 'referral_id', v_ref.id);
end
$fn$;

revoke all on function app.affiliate_attach(uuid, text, text, timestamptz, text, text)
  from public, anon, authenticated, service_role;

create or replace function public.affiliate_attach_checkout(
  p_request uuid, p_code text, p_source text, p_touched_at timestamptz,
  p_ip_hash text, p_visitor text
) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'referrals are attached by Lucent''s server' using errcode = 'insufficient_privilege';
  end if;
  return app.affiliate_attach(p_request, p_code, p_source, p_touched_at, p_ip_hash, p_visitor);
end
$fn$;

revoke all on function public.affiliate_attach_checkout(uuid, text, text, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.affiliate_attach_checkout(uuid, text, text, timestamptz, text, text)
  to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. The commission engine
-- ═══════════════════════════════════════════════════════════════════════════

-- Everything the programme owes for ONE referred office, recomputed from the
-- facts every time it is asked: the referral linked to the office, its first
-- PAID ANNUAL invoice (a line that runs twelve months — monthly never
-- qualifies), and what that payment actually netted Lucent. Idempotent: a
-- second call writes nothing new. A commission the admin has already
-- approved, paid or voided — or whose net the admin set by hand — is never
-- rewritten by it.
create or replace function app.affiliate_evaluate_org(p_org uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_ref public.affiliate_referrals;
  v_aff public.affiliates;
  v_inv public.subscription_invoices;
  v_com public.affiliate_commissions;
  v_net bigint;
  v_est boolean;
  v_amount bigint;
begin
  if p_org is null then
    return;
  end if;

  select * into v_ref from public.affiliate_referrals
   where referred_org_id = p_org and status <> 'void'
   limit 1;
  if v_ref.id is null then
    return;
  end if;
  select * into v_aff from public.affiliates where id = v_ref.affiliate_id;

  select i.* into v_inv
    from public.subscription_invoices i
   where i.org_id = p_org
     and i.status = 'paid'
     and i.paid_at is not null
     and exists (
       select 1 from public.subscription_invoice_lines l
        where l.invoice_id = i.id
          and l.period_end >= (l.period_start + interval '12 months')::date
     )
   order by i.paid_at
   limit 1;

  if v_inv.id is null then
    return;  -- still monthly, or the annual invoice is not paid yet
  end if;

  select s.net_baisa, s.net_is_estimate into v_net, v_est
    from public.subscription_settlements s where s.invoice_id = v_inv.id;
  -- No settlement row: an invoice settled by bank transfer and marked paid by
  -- hand. No processor took a cut, so the net is the invoice.
  v_net := coalesce(v_net, v_inv.total_baisa);
  v_est := coalesce(v_est, false);
  v_amount := app.affiliate_commission_baisa(v_net);

  select * into v_com from public.affiliate_commissions where referral_id = v_ref.id;

  if v_com.id is null then
    insert into public.affiliate_commissions
      (referral_id, affiliate_id, invoice_id, gross_baisa, net_baisa, net_is_estimate,
       rate_bps, cap_baisa, amount_baisa, status, payment_cleared_at, eligible_at)
    values
      (v_ref.id, v_ref.affiliate_id, v_inv.id, v_inv.total_baisa, v_net, v_est,
       app.affiliate_rate_bps(), app.affiliate_cap_baisa(), v_amount, 'pending',
       v_inv.paid_at, v_inv.paid_at + app.affiliate_hold())
    returning * into v_com;

    update public.affiliate_referrals
       set status = 'converted', converted_at = coalesce(converted_at, now()),
           subscribed_at = coalesce(subscribed_at, now())
     where id = v_ref.id;

    perform app.affiliate_log(v_ref.affiliate_id, 'commission', v_com.id, 'commission.created', null, null,
      jsonb_build_object('gross_baisa', v_inv.total_baisa, 'net_baisa', v_net,
                         'net_is_estimate', v_est, 'amount_baisa', v_amount,
                         'eligible_at', v_com.eligible_at));
    perform app.notify_admin('referral_converted',
      'Referred client went annual: ' || coalesce(v_ref.office_name, 'an office'),
      'عميل مُحال اشترك سنويًا: ' || coalesce(v_ref.office_name, 'مكتب'),
      v_aff.full_name || ' (' || v_aff.code || ') earns ' || to_char(v_amount / 1000.0, 'FM999990.000')
        || ' OMR, payable from ' || to_char(v_com.eligible_at, 'YYYY-MM-DD') || '.',
      'يستحق ' || v_aff.full_name || ' (' || v_aff.code || ') مبلغ ' || to_char(v_amount / 1000.0, 'FM999990.000')
        || ' ر.ع، قابل للصرف من ' || to_char(v_com.eligible_at, 'YYYY-MM-DD') || '.',
      '/admin/affiliates/' || v_ref.affiliate_id, 'referral_converted:' || v_ref.id);
  elsif v_com.status = 'pending'
        and not v_com.net_overridden
        and (v_com.invoice_id, v_com.net_baisa, v_com.net_is_estimate)
            is distinct from (v_inv.id, v_net, v_est) then
    update public.affiliate_commissions
       set invoice_id = v_inv.id, gross_baisa = v_inv.total_baisa, net_baisa = v_net,
           net_is_estimate = v_est, amount_baisa = v_amount
     where id = v_com.id;
    perform app.affiliate_log(v_ref.affiliate_id, 'commission', v_com.id, 'commission.recalculated', null,
      jsonb_build_object('net_baisa', v_com.net_baisa, 'amount_baisa', v_com.amount_baisa),
      jsonb_build_object('net_baisa', v_net, 'amount_baisa', v_amount));
  end if;
end
$fn$;

revoke all on function app.affiliate_evaluate_org(uuid) from public, anon, authenticated;

-- A paid invoice may complete a referral. Stands down inside the demo clone
-- and teardown (0046), where no referral can exist.
create or replace function app.affiliate_on_invoice() returns trigger
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
begin
  if app.demo_cloning() then
    return null;
  end if;
  perform app.affiliate_evaluate_org(new.org_id);
  return null;
end
$fn$;

revoke all on function app.affiliate_on_invoice() from public, anon, authenticated;

drop trigger if exists subscription_invoices_affiliate on public.subscription_invoices;
create trigger subscription_invoices_affiliate
  after insert or update of status on public.subscription_invoices
  for each row when (new.status = 'paid')
  execute function app.affiliate_on_invoice();

-- A checkout request became an office: its referral (made server-to-server at
-- checkout, or — if that call never landed — from the code the request row
-- itself carries) now names the office, and any OTHER unlinked referral for
-- the same client is voided so no second partner is left waiting on it.
create or replace function app.affiliate_on_provision() returns trigger
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_ref public.affiliate_referrals;
begin
  select * into v_ref from public.affiliate_referrals where checkout_request_id = new.id;

  if v_ref.id is null and new.referral_code is not null then
    perform app.affiliate_attach(
      new.id, new.referral_code, coalesce(new.referral_source, 'code'), new.created_at, null, null);
    select * into v_ref from public.affiliate_referrals where checkout_request_id = new.id;
  end if;

  if v_ref.id is null or v_ref.status = 'void' then
    return null;
  end if;

  update public.affiliate_referrals
     set referred_org_id = new.provisioned_org_id,
         status = case when status = 'signed_up' then 'subscribed' else status end,
         subscribed_at = coalesce(subscribed_at, now())
   where id = v_ref.id
     and referred_org_id is null;

  update public.affiliate_referrals r
     set status = 'void', void_reason = 'attributed_elsewhere'
   where r.id <> v_ref.id
     and r.status = 'signed_up'
     and r.referred_org_id is null
     and lower(r.prospect_email) = lower(btrim(coalesce(new.email, '')));

  perform app.affiliate_log(v_ref.affiliate_id, 'referral', v_ref.id, 'referral.subscribed', null, null,
    jsonb_build_object('org_id', new.provisioned_org_id));
  perform app.affiliate_evaluate_org(new.provisioned_org_id);
  return null;
end
$fn$;

revoke all on function app.affiliate_on_provision() from public, anon, authenticated;

drop trigger if exists checkout_requests_affiliate on public.checkout_requests;
create trigger checkout_requests_affiliate
  after update of provisioned_org_id on public.checkout_requests
  for each row
  when (new.provisioned_org_id is not null and old.provisioned_org_id is distinct from new.provisioned_org_id)
  execute function app.affiliate_on_provision();

-- The gateway's receipt of a paid invoice: what actually reached Lucent. Keyed
-- by the payment reference the invoice was marked paid with (the Tap charge id
-- or the PayPal capture id), so the app need not know the invoice id.
-- Re-running it corrects the row; a pending commission follows the new net.
create or replace function public.record_subscription_settlement(
  p_reference text, p_provider text, p_net_baisa bigint, p_net_is_estimate boolean,
  p_currency text default 'OMR', p_gross_minor bigint default null, p_net_minor bigint default null
) returns boolean
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_inv public.subscription_invoices;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'settlements are recorded by Lucent''s server' using errcode = 'insufficient_privilege';
  end if;

  select * into v_inv from public.subscription_invoices
   where payment_reference = btrim(coalesce(p_reference, '')) and status = 'paid'
   order by paid_at desc nulls last
   limit 1;
  if v_inv.id is null then
    return false;
  end if;

  insert into public.subscription_settlements
    (invoice_id, provider, reference, gross_baisa, net_baisa, net_is_estimate,
     settlement_currency, settlement_gross_minor, settlement_net_minor)
  values
    (v_inv.id, p_provider, btrim(p_reference), v_inv.total_baisa,
     least(greatest(coalesce(p_net_baisa, v_inv.total_baisa), 0), v_inv.total_baisa),
     coalesce(p_net_is_estimate, false), upper(coalesce(p_currency, 'OMR')), p_gross_minor, p_net_minor)
  on conflict (invoice_id) do update
     set provider = excluded.provider,
         reference = excluded.reference,
         net_baisa = excluded.net_baisa,
         net_is_estimate = excluded.net_is_estimate,
         settlement_currency = excluded.settlement_currency,
         settlement_gross_minor = excluded.settlement_gross_minor,
         settlement_net_minor = excluded.settlement_net_minor,
         recorded_at = now();

  perform app.affiliate_evaluate_org(v_inv.org_id);
  return true;
end
$fn$;

revoke all on function public.record_subscription_settlement(text, text, bigint, boolean, text, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.record_subscription_settlement(text, text, bigint, boolean, text, bigint, bigint)
  to service_role;

-- The daily step: a pending commission whose month has passed becomes payable
-- — unless its partner is suspended or its office has cancelled (or asked to),
-- in which case it waits for a human. Returns how many moved.
create or replace function public.affiliate_promote_eligible() returns integer
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_row record;
  v_count integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'commissions are promoted by Lucent''s server' using errcode = 'insufficient_privilege';
  end if;

  for v_row in
    select c.id, c.affiliate_id, c.amount_baisa, a.full_name, a.code, r.office_name
      from public.affiliate_commissions c
      join public.affiliates a on a.id = c.affiliate_id
      join public.affiliate_referrals r on r.id = c.referral_id
      left join public.organizations o on o.id = r.referred_org_id
     where c.status = 'pending'
       and c.eligible_at <= now()
       and a.status = 'active'
       and r.status <> 'void'
       and (o.id is null or (o.subscription_status <> 'cancelled' and not o.cancel_at_period_end))
  loop
    update public.affiliate_commissions
       set status = 'eligible', approved_at = now()
     where id = v_row.id and status = 'pending';
    perform app.affiliate_log(v_row.affiliate_id, 'commission', v_row.id, 'commission.eligible', null,
      jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'eligible'));
    perform app.notify_admin('commission_eligible',
      'Commission ready to pay: ' || v_row.full_name,
      'عمولة جاهزة للصرف: ' || v_row.full_name,
      to_char(v_row.amount_baisa / 1000.0, 'FM999990.000') || ' OMR for ' || coalesce(v_row.office_name, 'a referred office') || ' (' || v_row.code || ').',
      to_char(v_row.amount_baisa / 1000.0, 'FM999990.000') || ' ر.ع عن ' || coalesce(v_row.office_name, 'مكتب مُحال') || ' (' || v_row.code || ').',
      '/admin/affiliates/' || v_row.affiliate_id, 'commission_eligible:' || v_row.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$fn$;

revoke all on function public.affiliate_promote_eligible() from public, anon, authenticated;
grant execute on function public.affiliate_promote_eligible() to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. The partner's own doors — found by auth.uid(), never by an id
-- ═══════════════════════════════════════════════════════════════════════════

-- How a partner sees a referral: four plain states.
--   pending   — signed up, or paid and inside the one-month hold
--   ready     — eligible for payout
--   paid      — paid out
--   void      — cancelled
create or replace function app.affiliate_public_status(p_referral text, p_commission text)
  returns text
language sql immutable set search_path = public, pg_temp
as $fn$
  select case
    when p_referral = 'void' or p_commission = 'void' then 'void'
    when p_commission = 'paid' then 'paid'
    when p_commission = 'eligible' then 'ready'
    else 'pending'
  end
$fn$;

revoke all on function app.affiliate_public_status(text, text) from public, anon;
grant execute on function app.affiliate_public_status(text, text) to authenticated, service_role;

-- The whole dashboard in one read. MASKED by construction: the referral rows
-- carry a first name and an office name, a date, a state, the partner's own
-- commission and its eligibility date — never the client's email, phone, unit
-- count or what they pay.
create or replace function public.affiliate_portal() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
declare
  v_aff public.affiliates;
begin
  select * into v_aff from public.affiliates where user_id = auth.uid();
  if v_aff.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'full_name', v_aff.full_name,
      'email', v_aff.email,
      'phone', v_aff.phone,
      'id_number_last4', right(v_aff.id_number, 4),
      'bank_name', v_aff.bank_name,
      'iban', v_aff.iban,
      'code', v_aff.code,
      'status', v_aff.status,
      'email_verified', v_aff.email_verified_at is not null,
      'locale', v_aff.locale,
      'joined_at', v_aff.created_at
    ),
    'stats', jsonb_build_object(
      'clicks', (select count(*) from public.affiliate_clicks where affiliate_id = v_aff.id),
      'signups', (select count(*) from public.affiliate_referrals where affiliate_id = v_aff.id and status <> 'void'),
      'converted', (select count(*) from public.affiliate_referrals where affiliate_id = v_aff.id and status = 'converted'),
      'lifetime_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions
                          where affiliate_id = v_aff.id and status <> 'void')
    ),
    'balances', jsonb_build_object(
      'pending_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions
                         where affiliate_id = v_aff.id and status = 'pending'),
      'eligible_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions
                          where affiliate_id = v_aff.id and status = 'eligible'),
      'paid_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions
                      where affiliate_id = v_aff.id and status = 'paid')
    ),
    'referrals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id,
               'first_name', r.contact_first_name,
               'office', r.office_name,
               'signed_up_at', r.signed_up_at,
               'status', app.affiliate_public_status(r.status, c.status),
               'commission_baisa', case when c.status is null or c.status = 'void' then null else c.amount_baisa end,
               'eligible_at', case when c.status in ('pending', 'eligible') then c.eligible_at end
             ) order by r.signed_up_at desc)
        from public.affiliate_referrals r
        left join public.affiliate_commissions c on c.referral_id = r.id
       where r.affiliate_id = v_aff.id
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'paid_at', p.paid_at, 'amount_baisa', p.amount_baisa,
               'method', p.method, 'reference', p.reference
             ) order by p.paid_at desc)
        from public.affiliate_payouts p
       where p.affiliate_id = v_aff.id
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.affiliate_portal() from public, anon;
grant execute on function public.affiliate_portal() to authenticated, service_role;

-- A partner edits their own name, phone and payout details. Email and ID
-- number are identity, not preferences: they change through Lucent.
create or replace function public.affiliate_update_profile(
  p_full_name text, p_phone text, p_bank_name text, p_iban text
) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_before public.affiliates;
  v_after  public.affiliates;
begin
  select * into v_before from public.affiliates where user_id = auth.uid();
  if v_before.id is null then
    raise exception 'not a partner account' using errcode = 'insufficient_privilege';
  end if;

  update public.affiliates
     set full_name = btrim(p_full_name),
         phone = btrim(p_phone),
         bank_name = btrim(p_bank_name),
         iban = upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g'))
   where id = v_before.id
  returning * into v_after;

  perform app.affiliate_log(v_before.id, 'affiliate', v_before.id, 'affiliate.profile_updated', null,
    jsonb_build_object('full_name', v_before.full_name, 'phone', v_before.phone,
                       'bank_name', v_before.bank_name, 'iban_last4', right(v_before.iban, 4)),
    jsonb_build_object('full_name', v_after.full_name, 'phone', v_after.phone,
                       'bank_name', v_after.bank_name, 'iban_last4', right(v_after.iban, 4)));
end
$fn$;

revoke all on function public.affiliate_update_profile(text, text, text, text) from public, anon;
grant execute on function public.affiliate_update_profile(text, text, text, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  8. Lucent's admin doors — platform admin to read, and aal2 to act
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.require_affiliate_admin(p_act boolean) returns void
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if p_act and not app.session_is_aal2() then
    raise exception 'two-factor authentication is required for this action'
      using errcode = 'insufficient_privilege';
  end if;
end
$fn$;

revoke all on function app.require_affiliate_admin(boolean) from public, anon;
grant execute on function app.require_affiliate_admin(boolean) to authenticated, service_role;

create or replace function app.require_reason(p_reason text) returns text
language plpgsql immutable set search_path = public, pg_temp
as $fn$
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'a reason is required' using errcode = 'check_violation';
  end if;
  return btrim(p_reason);
end
$fn$;

revoke all on function app.require_reason(text) from public, anon;
grant execute on function app.require_reason(text) to authenticated, service_role;

-- The list: every partner with their totals.
create or replace function public.admin_affiliates_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.id, 'full_name', a.full_name, 'email', a.email, 'phone', a.phone,
             'code', a.code, 'status', a.status, 'email_verified', a.email_verified_at is not null,
             'created_at', a.created_at,
             'clicks', (select count(*) from public.affiliate_clicks c where c.affiliate_id = a.id),
             'signups', (select count(*) from public.affiliate_referrals r where r.affiliate_id = a.id and r.status <> 'void'),
             'converted', (select count(*) from public.affiliate_referrals r where r.affiliate_id = a.id and r.status = 'converted'),
             'flagged', (select count(*) from public.affiliate_referrals r where r.affiliate_id = a.id and cardinality(r.flags) > 0),
             'pending_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions c where c.affiliate_id = a.id and c.status = 'pending'),
             'eligible_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions c where c.affiliate_id = a.id and c.status = 'eligible'),
             'paid_baisa', (select coalesce(sum(amount_baisa), 0) from public.affiliate_commissions c where c.affiliate_id = a.id and c.status = 'paid')
           ) order by a.created_at desc)
      from public.affiliates a
  ), '[]'::jsonb);
end
$fn$;

revoke all on function public.admin_affiliates_list() from public, anon;
grant execute on function public.admin_affiliates_list() to authenticated, service_role;

-- One partner, whole: identity and payout details in full (Lucent pays them),
-- every referral with the office it became, the net received and the
-- commission calculated from it, the payouts, and the trail.
create or replace function public.admin_affiliate_detail(p_affiliate uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
declare
  v_aff public.affiliates;
begin
  perform app.require_affiliate_admin(false);
  select * into v_aff from public.affiliates where id = p_affiliate;
  if v_aff.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'affiliate', to_jsonb(v_aff) - 'signup_ip_hash' - 'signup_device',
    'clicks', (select count(*) from public.affiliate_clicks where affiliate_id = v_aff.id),
    'referrals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'status', r.status, 'void_reason', r.void_reason, 'source', r.source,
               'flags', r.flags, 'first_name', r.contact_first_name, 'office', r.office_name,
               'prospect_email', r.prospect_email, 'prospect_phone', r.prospect_phone,
               'signed_up_at', r.signed_up_at, 'subscribed_at', r.subscribed_at,
               'converted_at', r.converted_at, 'org_id', r.referred_org_id,
               'org_name', o.name_en, 'org_slug', o.slug,
               'commission', case when c.id is null then null else jsonb_build_object(
                 'id', c.id, 'status', c.status, 'gross_baisa', c.gross_baisa,
                 'net_baisa', c.net_baisa, 'net_is_estimate', c.net_is_estimate,
                 'net_overridden', c.net_overridden, 'rate_bps', c.rate_bps,
                 'cap_baisa', c.cap_baisa, 'amount_baisa', c.amount_baisa,
                 'payment_cleared_at', c.payment_cleared_at, 'eligible_at', c.eligible_at,
                 'paid_at', c.paid_at, 'void_reason', c.void_reason,
                 'provider', s.provider, 'settlement_currency', s.settlement_currency,
                 'settlement_net_minor', s.settlement_net_minor
               ) end
             ) order by r.signed_up_at desc)
        from public.affiliate_referrals r
        left join public.organizations o on o.id = r.referred_org_id
        left join public.affiliate_commissions c on c.referral_id = r.id
        left join public.subscription_settlements s on s.invoice_id = c.invoice_id
       where r.affiliate_id = v_aff.id
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.paid_at desc)
        from public.affiliate_payouts p where p.affiliate_id = v_aff.id
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id, 'action', e.action, 'subject_type', e.subject_type,
               'subject_id', e.subject_id, 'reason', e.reason, 'actor_id', e.actor_id,
               'created_at', e.created_at
             ) order by e.created_at desc)
        from (select * from public.affiliate_events where affiliate_id = v_aff.id
               order by created_at desc limit 200) e
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_affiliate_detail(uuid) from public, anon;
grant execute on function public.admin_affiliate_detail(uuid) to authenticated, service_role;

create or replace function public.admin_affiliate_set_status(p_affiliate uuid, p_status text, p_reason text)
  returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_reason text;
  v_before text;
begin
  perform app.require_affiliate_admin(true);
  v_reason := app.require_reason(p_reason);
  if p_status not in ('active', 'suspended') then
    raise exception 'a partner is active or suspended' using errcode = 'check_violation';
  end if;
  select status into v_before from public.affiliates where id = p_affiliate for update;
  if v_before is null then
    raise exception 'no such partner' using errcode = 'foreign_key_violation';
  end if;
  if v_before = p_status then
    return;
  end if;
  update public.affiliates set status = p_status where id = p_affiliate;
  perform app.affiliate_log(p_affiliate, 'affiliate', p_affiliate, 'affiliate.' || p_status, v_reason,
    jsonb_build_object('status', v_before), jsonb_build_object('status', p_status));
end
$fn$;

revoke all on function public.admin_affiliate_set_status(uuid, text, text) from public, anon;
grant execute on function public.admin_affiliate_set_status(uuid, text, text) to authenticated, service_role;

create or replace function public.admin_referral_void(p_referral uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_reason text;
  v_ref public.affiliate_referrals;
begin
  perform app.require_affiliate_admin(true);
  v_reason := app.require_reason(p_reason);
  select * into v_ref from public.affiliate_referrals where id = p_referral for update;
  if v_ref.id is null then
    raise exception 'no such referral' using errcode = 'foreign_key_violation';
  end if;
  if v_ref.status = 'void' then
    return;
  end if;
  update public.affiliate_referrals set status = 'void', void_reason = v_reason where id = v_ref.id;
  update public.affiliate_commissions
     set status = 'void', void_reason = v_reason, voided_at = now()
   where referral_id = v_ref.id and status in ('pending', 'eligible');
  perform app.affiliate_log(v_ref.affiliate_id, 'referral', v_ref.id, 'referral.voided', v_reason,
    jsonb_build_object('status', v_ref.status), jsonb_build_object('status', 'void'));
end
$fn$;

revoke all on function public.admin_referral_void(uuid, text) from public, anon;
grant execute on function public.admin_referral_void(uuid, text) to authenticated, service_role;

-- Approve early: pending → eligible before the month is up.
create or replace function public.admin_commission_approve(p_commission uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_reason text;
  v_com public.affiliate_commissions;
begin
  perform app.require_affiliate_admin(true);
  v_reason := app.require_reason(p_reason);
  select * into v_com from public.affiliate_commissions where id = p_commission for update;
  if v_com.id is null then
    raise exception 'no such commission' using errcode = 'foreign_key_violation';
  end if;
  if v_com.status <> 'pending' then
    raise exception 'only a pending commission can be approved (this one is %)', v_com.status
      using errcode = 'check_violation';
  end if;
  update public.affiliate_commissions set status = 'eligible', approved_at = now() where id = v_com.id;
  perform app.affiliate_log(v_com.affiliate_id, 'commission', v_com.id, 'commission.approved', v_reason,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'eligible'));
end
$fn$;

revoke all on function public.admin_commission_approve(uuid, text) from public, anon;
grant execute on function public.admin_commission_approve(uuid, text) to authenticated, service_role;

create or replace function public.admin_commission_void(p_commission uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_reason text;
  v_com public.affiliate_commissions;
begin
  perform app.require_affiliate_admin(true);
  v_reason := app.require_reason(p_reason);
  select * into v_com from public.affiliate_commissions where id = p_commission for update;
  if v_com.id is null then
    raise exception 'no such commission' using errcode = 'foreign_key_violation';
  end if;
  if v_com.status not in ('pending', 'eligible') then
    raise exception 'only an unpaid commission can be voided (this one is %)', v_com.status
      using errcode = 'check_violation';
  end if;
  update public.affiliate_commissions
     set status = 'void', void_reason = v_reason, voided_at = now()
   where id = v_com.id;
  perform app.affiliate_log(v_com.affiliate_id, 'commission', v_com.id, 'commission.voided', v_reason,
    jsonb_build_object('status', v_com.status), jsonb_build_object('status', 'void'));
end
$fn$;

revoke all on function public.admin_commission_void(uuid, text) from public, anon;
grant execute on function public.admin_commission_void(uuid, text) to authenticated, service_role;

-- Correct the net (Tap's real fee from the settlement report, a refund, a
-- charge-back adjustment). The amount follows: min(20% of the new net, cap),
-- at the rate and cap the commission was written with.
create or replace function public.admin_commission_set_net(p_commission uuid, p_net_baisa bigint, p_reason text)
  returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_reason text;
  v_com public.affiliate_commissions;
  v_amount bigint;
begin
  perform app.require_affiliate_admin(true);
  v_reason := app.require_reason(p_reason);
  select * into v_com from public.affiliate_commissions where id = p_commission for update;
  if v_com.id is null then
    raise exception 'no such commission' using errcode = 'foreign_key_violation';
  end if;
  if v_com.status not in ('pending', 'eligible') then
    raise exception 'only an unpaid commission can be corrected (this one is %)', v_com.status
      using errcode = 'check_violation';
  end if;
  if p_net_baisa is null or p_net_baisa < 0 or p_net_baisa > v_com.gross_baisa then
    raise exception 'the net must be between zero and the gross the client paid' using errcode = 'check_violation';
  end if;
  v_amount := least(floor((p_net_baisa * v_com.rate_bps + 5000) / 10000)::bigint, v_com.cap_baisa);
  update public.affiliate_commissions
     set net_baisa = p_net_baisa, net_is_estimate = false, net_overridden = true, amount_baisa = v_amount
   where id = v_com.id;
  perform app.affiliate_log(v_com.affiliate_id, 'commission', v_com.id, 'commission.net_set', v_reason,
    jsonb_build_object('net_baisa', v_com.net_baisa, 'amount_baisa', v_com.amount_baisa),
    jsonb_build_object('net_baisa', p_net_baisa, 'amount_baisa', v_amount));
end
$fn$;

revoke all on function public.admin_commission_set_net(uuid, bigint, text) from public, anon;
grant execute on function public.admin_commission_set_net(uuid, bigint, text) to authenticated, service_role;

-- Record a transfer to a partner: the eligible commissions it covers are
-- marked paid, and the payout carries their sum, the method and the bank's
-- reference.
create or replace function public.admin_affiliate_record_payout(
  p_affiliate uuid, p_commission_ids uuid[], p_method text, p_reference text, p_reason text
) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_reason text;
  v_total bigint;
  v_count integer;
  v_payout uuid;
  v_name text;
begin
  perform app.require_affiliate_admin(true);
  v_reason := app.require_reason(p_reason);
  if p_method not in ('bank_transfer', 'cash', 'other') then
    raise exception 'a payout is a bank transfer, cash or other' using errcode = 'check_violation';
  end if;
  if coalesce(cardinality(p_commission_ids), 0) = 0 then
    raise exception 'a payout covers at least one commission' using errcode = 'check_violation';
  end if;

  select count(*), coalesce(sum(amount_baisa), 0) into v_count, v_total
    from public.affiliate_commissions
   where id = any (p_commission_ids)
     and affiliate_id = p_affiliate
     and status = 'eligible';
  if v_count <> cardinality(p_commission_ids) then
    raise exception 'every commission in a payout must be this partner''s and ready for payout'
      using errcode = 'check_violation';
  end if;
  if v_total <= 0 then
    raise exception 'nothing to pay' using errcode = 'check_violation';
  end if;

  insert into public.affiliate_payouts (affiliate_id, amount_baisa, method, reference, note, recorded_by)
  values (p_affiliate, v_total, p_method, nullif(btrim(coalesce(p_reference, '')), ''), v_reason,
          case when exists (select 1 from auth.users where id = auth.uid()) then auth.uid() end)
  returning id into v_payout;

  update public.affiliate_commissions
     set status = 'paid', paid_at = now(), payout_id = v_payout
   where id = any (p_commission_ids);

  perform app.affiliate_log(p_affiliate, 'payout', v_payout, 'payout.recorded', v_reason, null,
    jsonb_build_object('amount_baisa', v_total, 'method', p_method, 'reference', p_reference,
                       'commission_ids', to_jsonb(p_commission_ids)));

  select full_name into v_name from public.affiliates where id = p_affiliate;
  perform app.notify_admin('payout_recorded',
    'Payout recorded: ' || v_name,
    'تم تسجيل دفعة: ' || v_name,
    to_char(v_total / 1000.0, 'FM999990.000') || ' OMR · ' || p_method || coalesce(' · ' || nullif(btrim(p_reference), ''), ''),
    to_char(v_total / 1000.0, 'FM999990.000') || ' ر.ع · ' || p_method || coalesce(' · ' || nullif(btrim(p_reference), ''), ''),
    '/admin/affiliates/' || p_affiliate, 'payout_recorded:' || v_payout);
  return v_payout;
end
$fn$;

revoke all on function public.admin_affiliate_record_payout(uuid, uuid[], text, text, text) from public, anon;
grant execute on function public.admin_affiliate_record_payout(uuid, uuid[], text, text, text) to authenticated, service_role;

-- The notification centre.
create or replace function public.admin_notifications_feed(p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return jsonb_build_object(
    'unread', (select count(*) from public.admin_notifications where read_at is null),
    'items', coalesce((
      select jsonb_agg(to_jsonb(n) - 'dedupe_key' - 'emailed_at' order by n.created_at desc)
        from (select * from public.admin_notifications
               order by created_at desc
               limit greatest(1, least(coalesce(p_limit, 50), 200))) n
    ), '[]'::jsonb)
  );
end
$fn$;

revoke all on function public.admin_notifications_feed(integer) from public, anon;
grant execute on function public.admin_notifications_feed(integer) to authenticated, service_role;

-- Mark some (or, with null, all) as read.
create or replace function public.admin_notifications_mark_read(p_ids uuid[] default null) returns integer
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_count integer;
begin
  perform app.require_affiliate_admin(false);
  update public.admin_notifications
     set read_at = now()
   where read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end
$fn$;

revoke all on function public.admin_notifications_mark_read(uuid[]) from public, anon;
grant execute on function public.admin_notifications_mark_read(uuid[]) to authenticated, service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
select public.assert_security_invariants();
