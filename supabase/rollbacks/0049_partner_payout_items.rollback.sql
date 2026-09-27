-- 0049_partner_payout_items.rollback.sql
--
-- Undoes 0049: restates affiliate_portal() exactly as 0047 left it (no
-- payout_id on referrals). Run BY HAND, only if 0049 has to be reverted - see
-- README.md. The portal pages read the field as optional, so nothing breaks
-- when it goes: the Payouts page simply stops listing the clients a transfer
-- paid.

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

select public.assert_security_invariants();
