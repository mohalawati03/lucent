-- ═══════════════════════════════════════════════════════════════════════════
--  0072 — THE REFERRAL PROGRAMME ON THE TWO PLANS (founder, 2026-10-05).
--  Replaces 0047/0050's "15% of the first year's net, capped at 50 OMR":
--
--    • 50 OMR flat per referred client, one time, the same on either plan;
--    • yearly subscriptions only — a monthly referral earns nothing;
--    • payable one month after the client's yearly payment clears, and never
--      before that payment's 30-day refund window has closed;
--    • one payout per client, ever — never again on a renewal;
--    • a client refunded inside those 30 days → the payout is cancelled.
--
--  Nothing is priced on what a payment netted any more, so what existed only
--  to work that out goes with the old offer: the rate, the cap, the net, the
--  gross and the admin's net correction on every commission, and 0047's
--  subscription settlements (the gateway's net per payment). Commissions not
--  yet paid move to the flat 50 — never below what they were, since the old
--  cap was 50 — and wait for the refund window like a new one does.
--
--  A refund needs a door the database can see, so Lucent's admin gains one:
--  public.admin_cancel_with_refund() ends a yearly subscription inside its
--  first 30 days, and cancel_subscription() — which that door, and every
--  billing job, goes through — cancels the referral payout whenever it finds
--  a refund due.
--
--  Idempotent: re-running it changes nothing.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The offer, in one place each
-- ═══════════════════════════════════════════════════════════════════════════

-- 50 OMR, whatever the plan and whatever the payment netted.
drop function if exists app.affiliate_commission_baisa(bigint);
create or replace function app.affiliate_commission_baisa() returns bigint
language sql immutable set search_path = public, pg_temp
as $fn$ select 50000::bigint $fn$;

revoke all on function app.affiliate_commission_baisa() from public, anon;
grant execute on function app.affiliate_commission_baisa() to authenticated, service_role;

-- A yearly subscription's full-refund window, from the day its term starts
-- (the refund policy, §4.4). cancel_subscription() and the commission hold
-- read it here, so the two can never disagree.
create or replace function app.refund_window() returns interval
language sql immutable set search_path = public, pg_temp
as $fn$ select interval '30 days' $fn$;

revoke all on function app.refund_window() from public, anon;
grant execute on function app.refund_window() to authenticated, service_role;

drop function if exists app.affiliate_rate_bps();
drop function if exists app.affiliate_cap_baisa();

-- ═══════════════════════════════════════════════════════════════════════════
--  2. A commission is an amount, a payment and a window — nothing counted
-- ═══════════════════════════════════════════════════════════════════════════

-- When the refund window of the yearly payment a commission rests on closes.
alter table public.affiliate_commissions
  add column if not exists refund_window_ends_at timestamptz;

update public.affiliate_commissions c
   set refund_window_ends_at = coalesce(
         (select min(l.period_start)::timestamptz
            from public.subscription_invoice_lines l
           where l.invoice_id = c.invoice_id),
         date_trunc('day', c.payment_cleared_at)
       ) + app.refund_window()
 where c.refund_window_ends_at is null;

alter table public.affiliate_commissions alter column refund_window_ends_at set not null;

-- Every commission not yet paid is the flat 50 now, and waits for its refund
-- window like a new one — each change in the partner's trail.
do $do$
declare
  r record;
begin
  for r in
    select id, affiliate_id, status, amount_baisa, eligible_at, refund_window_ends_at
      from public.affiliate_commissions
     where status in ('pending', 'eligible')
       and (amount_baisa <> app.affiliate_commission_baisa()
            or (status = 'pending' and eligible_at < refund_window_ends_at))
  loop
    update public.affiliate_commissions
       set amount_baisa = app.affiliate_commission_baisa(),
           eligible_at  = case when status = 'pending'
                               then greatest(eligible_at, refund_window_ends_at)
                               else eligible_at end
     where id = r.id;
    perform app.affiliate_log(r.affiliate_id, 'commission', r.id, 'commission.repriced',
      'the programme pays 50 OMR per yearly client (2026-10-05)',
      jsonb_build_object('amount_baisa', r.amount_baisa, 'eligible_at', r.eligible_at),
      jsonb_build_object('amount_baisa', app.affiliate_commission_baisa(),
                         'eligible_at', case when r.status = 'pending'
                                             then greatest(r.eligible_at, r.refund_window_ends_at)
                                             else r.eligible_at end));
  end loop;
end
$do$;

alter table public.affiliate_commissions
  drop column if exists gross_baisa,
  drop column if exists net_baisa,
  drop column if exists net_is_estimate,
  drop column if exists net_overridden,
  drop column if exists rate_bps,
  drop column if exists cap_baisa;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. What existed only to price a commission on its net
-- ═══════════════════════════════════════════════════════════════════════════

drop function if exists public.admin_commission_set_net(uuid, bigint, text);
drop function if exists public.record_subscription_settlement(text, text, bigint, boolean, text, bigint, bigint);
drop table if exists public.subscription_settlements;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. Earning it: the first yearly payment, once
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function app.affiliate_evaluate_org(p_org uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $fn$
declare
  v_ref     public.affiliate_referrals;
  v_aff     public.affiliates;
  v_inv     public.subscription_invoices;
  v_inv_id  uuid;
  v_start   date;
  v_window  timestamptz;
  v_com     public.affiliate_commissions;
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

  -- One payout per client, ever: a commission written once — waiting, ready,
  -- paid or cancelled — is never written again, on a renewal or after a refund.
  if exists (select 1 from public.affiliate_commissions where referral_id = v_ref.id) then
    return;
  end if;

  -- The first yearly payment: a paid invoice with a twelve-month line.
  select i.id, min(l.period_start)
    into v_inv_id, v_start
    from public.subscription_invoices i
    join public.subscription_invoice_lines l on l.invoice_id = i.id
   where i.org_id = p_org
     and i.status = 'paid'
     and i.paid_at is not null
     and l.period_end >= (l.period_start + interval '12 months')::date
   group by i.id, i.paid_at
   order by i.paid_at
   limit 1;

  if v_inv_id is null then
    return;  -- monthly, or the yearly payment has not cleared yet
  end if;

  select * into v_inv from public.subscription_invoices where id = v_inv_id;
  select * into v_aff from public.affiliates where id = v_ref.affiliate_id;
  v_window := v_start::timestamptz + app.refund_window();

  insert into public.affiliate_commissions
    (referral_id, affiliate_id, invoice_id, amount_baisa, status,
     payment_cleared_at, refund_window_ends_at, eligible_at)
  values
    (v_ref.id, v_ref.affiliate_id, v_inv.id, app.affiliate_commission_baisa(), 'pending',
     v_inv.paid_at, v_window, greatest(v_inv.paid_at + app.affiliate_hold(), v_window))
  returning * into v_com;

  update public.affiliate_referrals
     set status = 'converted', converted_at = coalesce(converted_at, now()),
         subscribed_at = coalesce(subscribed_at, now())
   where id = v_ref.id;

  perform app.affiliate_log(v_ref.affiliate_id, 'commission', v_com.id, 'commission.created', null, null,
    jsonb_build_object('amount_baisa', v_com.amount_baisa, 'invoice_id', v_inv.id,
                       'refund_window_ends_at', v_com.refund_window_ends_at,
                       'eligible_at', v_com.eligible_at));
  perform app.notify_admin('referral_converted',
    'Referred client went annual: ' || coalesce(v_ref.office_name, 'an office'),
    'عميل مُحال اشترك سنويًا: ' || coalesce(v_ref.office_name, 'مكتب'),
    v_aff.full_name || ' (' || v_aff.code || ') earns ' || to_char(v_com.amount_baisa / 1000.0, 'FM999990.000')
      || ' OMR, payable from ' || to_char(v_com.eligible_at, 'YYYY-MM-DD') || '.',
    'يستحق ' || v_aff.full_name || ' (' || v_aff.code || ') مبلغ ' || to_char(v_com.amount_baisa / 1000.0, 'FM999990.000')
      || ' ر.ع، قابل للصرف من ' || to_char(v_com.eligible_at, 'YYYY-MM-DD') || '.',
    '/admin/affiliates/' || v_ref.affiliate_id, 'referral_converted:' || v_ref.id);
end
$fn$;

revoke all on function app.affiliate_evaluate_org(uuid) from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. Becoming payable
-- ═══════════════════════════════════════════════════════════════════════════

-- The daily step: a waiting commission whose month and refund window have
-- both passed becomes payable — unless its partner is suspended, its office
-- is cancelled, or the office asked to cancel while it could still be
-- refunded: then it waits for Lucent's admin (approve it, or void it).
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
       and c.refund_window_ends_at <= now()
       and a.status = 'active'
       and r.status <> 'void'
       and (o.id is null
            or (o.subscription_status <> 'cancelled'
                and not (o.cancellation_requested_at is not null
                         and o.cancellation_requested_at <= c.refund_window_ends_at)))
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
--  6. A refund cancels the payout
-- ═══════════════════════════════════════════════════════════════════════════

-- 0071's cancellation, and one more thing: when the refund is due, the
-- office's unpaid referral payout is cancelled with it (one already paid is
-- left for a human — it was approved early on purpose).
create or replace function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamptz default now())
  returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_admin        uuid := auth.uid();
  v_cycle        public.billing_cycle;
  v_started      timestamptz;
  v_access_until timestamptz;
  v_refund       boolean;
  v_retain_until timestamptz := p_now + interval '90 days';
  v_result       jsonb;
  v_com          record;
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
              and (p_now - v_started) <= app.refund_window();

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

  -- 0072: a client refunded inside the window earns its partner nothing.
  if v_refund then
    for v_com in
      select c.id, c.affiliate_id, c.status
        from public.affiliate_commissions c
        join public.affiliate_referrals r on r.id = c.referral_id
       where r.referred_org_id = p_org_id
         and c.status in ('pending', 'eligible')
       for update of c
    loop
      update public.affiliate_commissions
         set status = 'void', void_reason = 'client_refunded', voided_at = now()
       where id = v_com.id;
      perform app.affiliate_log(v_com.affiliate_id, 'commission', v_com.id, 'commission.voided',
        'client_refunded', jsonb_build_object('status', v_com.status), jsonb_build_object('status', 'void'));
    end loop;
  end if;

  return v_result;
end
$fn$;

revoke all on function public.cancel_subscription(uuid, text, timestamptz) from public, anon;
grant execute on function public.cancel_subscription(uuid, text, timestamptz) to authenticated, service_role;

-- Lucent's admin refunds a yearly subscription inside its first 30 days: the
-- subscription ends now (a refund and continued access exchange for each
-- other — the refund policy), the refund is recorded as due, and any referral
-- payout on the office is cancelled. The money itself goes back through the
-- payment provider or the bank, by hand; the answer says how much.
create or replace function public.admin_cancel_with_refund(p_org_id uuid, p_reason text)
  returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org    public.organizations;
  v_result jsonb;
  v_amount bigint;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a refund needs a stated reason' using errcode = 'check_violation';
  end if;

  select * into v_org from public.organizations where id = p_org_id for update;
  if v_org.id is null then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;
  if v_org.is_demo or v_org.demo_sandbox then
    raise exception 'a demo office is never refunded' using errcode = 'check_violation';
  end if;
  if v_org.subscription_status = 'cancelled' then
    raise exception 'this subscription is already cancelled' using errcode = 'check_violation';
  end if;
  if v_org.billing_cycle <> 'annual'
     or v_org.current_period_start is null
     or now() - v_org.current_period_start > app.refund_window() then
    raise exception 'only a yearly subscription inside its first 30 days is refunded'
      using errcode = 'check_violation', hint = 'outside_refund_window';
  end if;

  v_result := public.cancel_subscription(p_org_id, btrim(p_reason), now());

  -- What to return: the term's paid invoice.
  select i.total_baisa into v_amount
    from public.subscription_invoices i
   where i.org_id = p_org_id
     and i.status = 'paid'
     and i.period_start <= (now() at time zone 'Asia/Muscat')::date
   order by i.period_start desc, i.paid_at desc nulls last
   limit 1;

  return v_result || jsonb_build_object('refund_baisa', coalesce(v_amount, 0));
end
$fn$;

revoke all on function public.admin_cancel_with_refund(uuid, text) from public, anon;
grant execute on function public.admin_cancel_with_refund(uuid, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. What Lucent's admin reads about a partner
-- ═══════════════════════════════════════════════════════════════════════════

-- One partner, whole: identity and payout details in full (Lucent pays them),
-- every referral with the office it became and the commission it earned —
-- when the yearly payment cleared, when its refund window closes, when it
-- became payable — the payouts, and the trail.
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
                 'id', c.id, 'status', c.status, 'amount_baisa', c.amount_baisa,
                 'payment_cleared_at', c.payment_cleared_at,
                 'refund_window_ends_at', c.refund_window_ends_at,
                 'eligible_at', c.eligible_at,
                 'paid_at', c.paid_at, 'void_reason', c.void_reason
               ) end
             ) order by r.signed_up_at desc)
        from public.affiliate_referrals r
        left join public.organizations o on o.id = r.referred_org_id
        left join public.affiliate_commissions c on c.referral_id = r.id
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

select public.assert_security_invariants();
