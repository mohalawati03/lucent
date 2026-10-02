-- ROLLBACK for 0052_prospects.sql
--
-- Run BY HAND, only if 0052 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does:
--
-- DROPPED OUTRIGHT (0052 created them; nothing older to restore):
--   public.prospect_submit(jsonb), public.admin_prospects_list(),
--   public.admin_prospect_save(uuid, jsonb), public.admin_prospect_delete(uuid),
--   app.prospect_text(jsonb, text, integer), and the table public.prospects
--   with everything in it.
--
-- RESTORED TO ITS 0047 FORM:
--   admin_notifications_kind_check — without 'prospect_new'. Any notification
--   of that kind is deleted first, or the narrower check could not be added.
--
-- THE PIPELINE'S ROWS ARE LOST. Export them first if they matter:
--   copy (select * from public.prospects) to stdout with csv header;
--
-- BEFORE RUNNING: the website's /demo form posts to /api/internal/prospects and
-- the admin surface reads /admin/prospects. Revert those with this file, or the
-- form answers "couldn't send" to every visitor.

drop function if exists public.prospect_submit(jsonb);
drop function if exists public.admin_prospects_list();
drop function if exists public.admin_prospect_save(uuid, jsonb);
drop function if exists public.admin_prospect_delete(uuid);
drop function if exists app.prospect_text(jsonb, text, integer);
drop table if exists public.prospects;

delete from public.admin_notifications where kind = 'prospect_new';
alter table public.admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table public.admin_notifications add constraint admin_notifications_kind_check
  check (kind in (
    'affiliate_signup', 'referral_signup', 'referral_converted',
    'commission_eligible', 'affiliate_suspicious', 'payout_recorded'));

select public.assert_security_invariants();
