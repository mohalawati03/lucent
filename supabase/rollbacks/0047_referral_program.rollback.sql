-- ROLLBACK for 0047_referral_program.sql
--
-- Run BY HAND, only if 0047 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- DESTRUCTIVE: every partner, click, referral, commission, payout, trail line,
-- admin notification and settlement record is deleted with its table. Export
-- anything owed to a partner first (admin → Affiliates) — a commission that is
-- not in the database is a debt nobody can see.
--
-- What this file does:
--   • drops the two affiliate triggers and every 0047 function
--   • drops the eight 0047 tables
--   • drops the four checkout_requests columns and their checks, and restores
--     0041's anon insert grant (the column-level grants on the dropped columns
--     go with them)
--
-- Nothing pre-0047 was restated by 0047, so nothing needs restoring beyond the
-- grant.

begin;

drop trigger if exists subscription_invoices_affiliate on public.subscription_invoices;
drop trigger if exists checkout_requests_affiliate on public.checkout_requests;

drop function if exists public.admin_notifications_mark_read(uuid[]);
drop function if exists public.admin_notifications_feed(integer);
drop function if exists public.admin_affiliate_record_payout(uuid, uuid[], text, text, text);
drop function if exists public.admin_commission_set_net(uuid, bigint, text);
drop function if exists public.admin_commission_void(uuid, text);
drop function if exists public.admin_commission_approve(uuid, text);
drop function if exists public.admin_referral_void(uuid, text);
drop function if exists public.admin_affiliate_set_status(uuid, text, text);
drop function if exists public.admin_affiliate_detail(uuid);
drop function if exists public.admin_affiliates_list();
drop function if exists app.require_reason(text);
drop function if exists app.require_affiliate_admin(boolean);
drop function if exists public.affiliate_update_profile(text, text, text, text);
drop function if exists public.affiliate_portal();
drop function if exists app.affiliate_public_status(text, text);
drop function if exists public.affiliate_promote_eligible();
drop function if exists public.record_subscription_settlement(text, text, bigint, boolean, text, bigint, bigint);
drop function if exists app.affiliate_on_provision();
drop function if exists app.affiliate_on_invoice();
drop function if exists app.affiliate_evaluate_org(uuid);
drop function if exists public.affiliate_attach_checkout(uuid, text, text, timestamptz, text, text);
drop function if exists app.affiliate_attach(uuid, text, text, timestamptz, text, text);
drop function if exists public.affiliate_record_click(text, text, text, text, text);
drop function if exists public.affiliate_mark_verified(uuid);
drop function if exists public.affiliate_register(uuid, text, text, text, text, text, text, text, text, text);
drop function if exists app.phone_digits(text);
drop function if exists app.notify_admin(text, text, text, text, text, text, text);
drop function if exists app.affiliate_log(uuid, text, uuid, text, text, jsonb, jsonb);
drop function if exists app.affiliate_new_code();
drop function if exists app.affiliate_commission_baisa(bigint);
drop function if exists app.affiliate_hold();
drop function if exists app.affiliate_cap_baisa();
drop function if exists app.affiliate_rate_bps();

drop table if exists public.affiliate_events;
drop table if exists public.affiliate_commissions;
drop table if exists public.affiliate_payouts;
drop table if exists public.affiliate_referrals;
drop table if exists public.affiliate_clicks;
drop table if exists public.affiliates;
drop table if exists public.admin_notifications;
drop table if exists public.subscription_settlements;

alter table public.checkout_requests drop constraint if exists checkout_requests_referral_code_check;
alter table public.checkout_requests drop constraint if exists checkout_requests_referral_source_check;
alter table public.checkout_requests drop constraint if exists checkout_requests_payment_provider_check;
alter table public.checkout_requests drop constraint if exists checkout_requests_payment_order_id_check;
alter table public.checkout_requests drop column if exists referral_code;
alter table public.checkout_requests drop column if exists referral_source;
alter table public.checkout_requests drop column if exists payment_provider;
alter table public.checkout_requests drop column if exists payment_order_id;

grant insert (
  id, requested_slug, office_name, contact_name, email, phone, plan_cycle, units, locale
) on public.checkout_requests to anon;

select public.assert_security_invariants();

commit;
