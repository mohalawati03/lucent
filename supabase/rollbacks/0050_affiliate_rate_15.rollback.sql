-- 0050_affiliate_rate_15.rollback.sql
--
-- Undoes 0050: the rate back to 20% (2000 bps) and the commission engine back
-- to 0047's body. Run BY HAND, only if 0050 has to be reverted - see
-- README.md. Commissions written at 15% keep 15% either way (the rate is
-- stored on each row); the website and portal copy would need to say 20%
-- again.

create or replace function app.affiliate_rate_bps() returns integer
language sql immutable set search_path = public, pg_temp
as $fn$ select 2000 $fn$;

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
