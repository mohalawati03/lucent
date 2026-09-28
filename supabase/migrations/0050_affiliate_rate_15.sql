-- 0050_affiliate_rate_15.sql
--
-- The referral programme pays 15% of a referred client's first-year net, down
-- from 20% (founder, 2026-09-28). The cap is unchanged: 50 OMR per client.
--
-- Two restatements:
--
--   1. app.affiliate_rate_bps() -> 1500. Every commission calculated from now
--      on uses it. Each commission row stores the rate and cap it was written
--      with (rate_bps, cap_baisa), so nothing already recorded changes.
--
--   2. app.affiliate_evaluate_org(). When a gateway's settlement arrives after
--      the payment, a still-pending commission is recalculated from the real
--      net — and 0047 did that at TODAY's rate. Harmless while the rate never
--      moved; after this change it would quietly re-rate a commission earned
--      at 20%. The recalculation now uses the commission's own stored rate and
--      cap, exactly as admin_commission_set_net already does. Otherwise the
--      body is 0047's, line for line.
--
-- Idempotent: create-or-replace only, grants restated.

create or replace function app.affiliate_rate_bps() returns integer
language sql immutable set search_path = public, pg_temp
as $fn$ select 1500 $fn$;

revoke all on function app.affiliate_rate_bps() from public, anon;
grant execute on function app.affiliate_rate_bps() to authenticated, service_role;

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
$fn$;

revoke all on function app.affiliate_evaluate_org(uuid) from public, anon, authenticated;

select public.assert_security_invariants();
