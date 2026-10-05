-- ROLLBACK for 0072_affiliate_flat_50.sql — back to 15% of the first year's
-- net, capped at 50 OMR (0047/0050).
--
-- Run BY HAND, only if 0072 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md). Generated from the
-- catalogue: every object below is restored exactly as 0071 left it, and the
-- round trip (0072, this file, 0072 again) is checked against a 0071 database.
--
-- RESTORED: the rate (15%), the cap, the per-net commission, the admin's net
-- correction, 0047's subscription settlements, and the commission engine,
-- the daily promotion, cancel_subscription and the admin's partner detail as
-- 0071 left them.
--
-- DROPPED (0072 created them): the refund window helper, the commission's
-- refund_window_ends_at, and admin_cancel_with_refund.
--
-- NOT RECOVERABLE: the settlements recorded before 0072 (the table comes back
-- empty), and each unpaid commission's old amount — they stay at the 50 0072
-- gave them, never more than the old cap. The restored gross is the invoice's
-- total, the net is taken as the gross, and the rate and cap as 15% and 50.
--
-- BEFORE RUNNING: deploy the app and website from before 0072 in the same
-- release.

-- ── views 0072 changed ──────────────────────────────────────────────────────


-- ── triggers and policies 0072 added or changed ─────────────────────────────


-- ── the tables 0072 dropped, empty ──────────────────────────────────────────

create table if not exists public.subscription_settlements (
  invoice_id uuid not null,
  provider text not null,
  reference text,
  gross_baisa bigint not null,
  net_baisa bigint not null,
  net_is_estimate boolean default false not null,
  settlement_currency text default 'OMR'::text not null,
  settlement_gross_minor bigint,
  settlement_net_minor bigint,
  recorded_at timestamp with time zone default now() not null
);

-- ── the commission's old columns, filled from what is known ─────────────────

alter table public.affiliate_commissions add column if not exists gross_baisa bigint;
alter table public.affiliate_commissions add column if not exists net_baisa bigint;
alter table public.affiliate_commissions add column if not exists net_is_estimate boolean default false not null;
alter table public.affiliate_commissions add column if not exists net_overridden boolean default false not null;
alter table public.affiliate_commissions add column if not exists rate_bps integer;
alter table public.affiliate_commissions add column if not exists cap_baisa bigint;
update public.affiliate_commissions set gross_baisa = coalesce((select i.total_baisa from public.subscription_invoices i where i.id = invoice_id), amount_baisa) where gross_baisa is null;
alter table public.affiliate_commissions alter column gross_baisa set not null;
update public.affiliate_commissions set net_baisa = gross_baisa where net_baisa is null;
alter table public.affiliate_commissions alter column net_baisa set not null;
update public.affiliate_commissions set rate_bps = 1500 where rate_bps is null;
alter table public.affiliate_commissions alter column rate_bps set not null;
update public.affiliate_commissions set cap_baisa = 50000 where cap_baisa is null;
alter table public.affiliate_commissions alter column cap_baisa set not null;

-- ── constraints 0072 added or changed ───────────────────────────────────────


-- ── the columns 0072 added ──────────────────────────────────────────────────

alter table public.affiliate_commissions drop column if exists refund_window_ends_at;

-- ── columns both have, as 0071 had them ─────────────────────────────────────


-- ── constraints and indexes as 0071 had them ────────────────────────────────

alter table public.subscription_settlements add constraint subscription_settlements_gross_baisa_check CHECK ((gross_baisa >= 0));
alter table public.subscription_settlements add constraint subscription_settlements_net_baisa_check CHECK ((net_baisa >= 0));
alter table public.subscription_settlements add constraint subscription_settlements_pkey PRIMARY KEY (invoice_id);
alter table public.subscription_settlements add constraint subscription_settlements_provider_check CHECK ((provider = ANY (ARRAY['tap'::text, 'paypal'::text, 'bank_transfer'::text, 'other'::text])));
alter table public.subscription_settlements add constraint subscription_settlements_settlement_currency_check CHECK ((settlement_currency ~ '^[A-Z]{3}$'::text));
alter table public.subscription_settlements add constraint subscription_settlements_settlement_gross_minor_check CHECK (((settlement_gross_minor IS NULL) OR (settlement_gross_minor >= 0)));
alter table public.subscription_settlements add constraint subscription_settlements_settlement_net_minor_check CHECK (((settlement_net_minor IS NULL) OR (settlement_net_minor >= 0)));
alter table public.affiliate_commissions add constraint affiliate_commissions_cap_baisa_check CHECK ((cap_baisa >= 0));
alter table public.affiliate_commissions add constraint affiliate_commissions_gross_baisa_check CHECK ((gross_baisa >= 0));
alter table public.affiliate_commissions add constraint affiliate_commissions_net_baisa_check CHECK ((net_baisa >= 0));
alter table public.affiliate_commissions add constraint affiliate_commissions_rate_bps_check CHECK (((rate_bps >= 0) AND (rate_bps <= 10000)));
alter table public.subscription_settlements add constraint subscription_settlements_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES subscription_invoices(id) ON DELETE CASCADE;

-- ── functions 0072 created ──────────────────────────────────────────────────

drop function if exists app.affiliate_commission_baisa();
drop function if exists app.refund_window();
drop function if exists public.admin_cancel_with_refund(p_org_id uuid, p_reason text);

-- ── functions as 0071 left them ─────────────────────────────────────────────

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin        uuid := auth.uid();
  v_cycle        public.billing_cycle;
  v_started      timestamptz;
  v_access_until timestamptz;
  v_refund       boolean;
  v_retain_until timestamptz := p_now + interval '90 days';
  v_result       jsonb;
begin
  if not app.is_billing_caller() then
    raise exception 'cancellation is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a cancellation needs a stated reason' using errcode = 'check_violation';
  end if;

  select o.billing_cycle, o.current_period_start, o.current_period_end
    into v_cycle, v_started, v_access_until
    from public.organizations o
   where o.id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  v_refund := v_cycle = 'annual'
              and v_started is not null
              and (p_now - v_started) <= interval '30 days';

  update public.organizations
     set subscription_status = 'cancelled'
   where id = p_org_id;

  v_result := jsonb_build_object(
    'reason',        btrim(p_reason),
    'refund_due',    v_refund,
    'access_until',  v_access_until,
    'retain_until',  v_retain_until
  );

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'subscription_cancelled', 'organization', p_org_id,
    v_result, app.request_ip(), app.request_user_agent()
  );

  return v_result;
end
$function$;
revoke all on function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone) to authenticated;
grant execute on function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION app.affiliate_rate_bps()
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ select 1500 $function$;
revoke all on function app.affiliate_rate_bps() from public, anon, authenticated, service_role;
grant execute on function app.affiliate_rate_bps() to authenticated;
grant execute on function app.affiliate_rate_bps() to service_role;

CREATE OR REPLACE FUNCTION app.affiliate_cap_baisa()
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ select 50000::bigint $function$;
revoke all on function app.affiliate_cap_baisa() from public, anon, authenticated, service_role;
grant execute on function app.affiliate_cap_baisa() to authenticated;
grant execute on function app.affiliate_cap_baisa() to service_role;

CREATE OR REPLACE FUNCTION app.affiliate_commission_baisa(p_net bigint)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select least(
    floor((greatest(coalesce(p_net, 0), 0) * app.affiliate_rate_bps() + 5000) / 10000)::bigint,
    app.affiliate_cap_baisa()
  )
$function$;
revoke all on function app.affiliate_commission_baisa(p_net bigint) from public, anon, authenticated, service_role;
grant execute on function app.affiliate_commission_baisa(p_net bigint) to authenticated;
grant execute on function app.affiliate_commission_baisa(p_net bigint) to service_role;

CREATE OR REPLACE FUNCTION app.affiliate_evaluate_org(p_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    -- 0050: at the rate and cap THIS commission was written with, never
    -- today's, so a commission earned before a rate change keeps its rate.
    v_amount := least(
      floor((greatest(v_net, 0) * v_com.rate_bps + 5000) / 10000)::bigint,
      v_com.cap_baisa
    );
    update public.affiliate_commissions
       set invoice_id = v_inv.id, gross_baisa = v_inv.total_baisa, net_baisa = v_net,
           net_is_estimate = v_est, amount_baisa = v_amount
     where id = v_com.id;
    perform app.affiliate_log(v_ref.affiliate_id, 'commission', v_com.id, 'commission.recalculated', null,
      jsonb_build_object('net_baisa', v_com.net_baisa, 'amount_baisa', v_com.amount_baisa),
      jsonb_build_object('net_baisa', v_net, 'amount_baisa', v_amount));
  end if;
end
$function$;
revoke all on function app.affiliate_evaluate_org(p_org uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_subscription_settlement(p_reference text, p_provider text, p_net_baisa bigint, p_net_is_estimate boolean, p_currency text DEFAULT 'OMR'::text, p_gross_minor bigint DEFAULT NULL::bigint, p_net_minor bigint DEFAULT NULL::bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.record_subscription_settlement(p_reference text, p_provider text, p_net_baisa bigint, p_net_is_estimate boolean, p_currency text, p_gross_minor bigint, p_net_minor bigint) from public, anon, authenticated, service_role;
grant execute on function public.record_subscription_settlement(p_reference text, p_provider text, p_net_baisa bigint, p_net_is_estimate boolean, p_currency text, p_gross_minor bigint, p_net_minor bigint) to service_role;

CREATE OR REPLACE FUNCTION public.affiliate_promote_eligible()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.affiliate_promote_eligible() from public, anon, authenticated, service_role;
grant execute on function public.affiliate_promote_eligible() to service_role;

CREATE OR REPLACE FUNCTION public.admin_affiliate_detail(p_affiliate uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.admin_affiliate_detail(p_affiliate uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_affiliate_detail(p_affiliate uuid) to authenticated;
grant execute on function public.admin_affiliate_detail(p_affiliate uuid) to service_role;

CREATE OR REPLACE FUNCTION public.admin_commission_set_net(p_commission uuid, p_net_baisa bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
revoke all on function public.admin_commission_set_net(p_commission uuid, p_net_baisa bigint, p_reason text) from public, anon, authenticated, service_role;
grant execute on function public.admin_commission_set_net(p_commission uuid, p_net_baisa bigint, p_reason text) to authenticated;
grant execute on function public.admin_commission_set_net(p_commission uuid, p_net_baisa bigint, p_reason text) to service_role;
reset check_function_bodies;

-- ── views as 0071 had them ──────────────────────────────────────────────────


-- ── triggers and policies as 0071 had them ──────────────────────────────────

alter table public.subscription_settlements enable row level security;
alter table public.subscription_settlements force row level security;
create policy subscription_settlements_admin_select on public.subscription_settlements as permissive for select to authenticated using (app.is_platform_admin());

-- ── grants as 0071 had them ─────────────────────────────────────────────────

revoke all on table public.subscription_settlements from public, anon, authenticated, service_role;
grant all on table public.subscription_settlements to service_role;

select public.assert_security_invariants();
