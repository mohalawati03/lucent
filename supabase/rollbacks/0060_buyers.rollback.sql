-- ROLLBACK for 0060_buyers.sql
--
-- Run BY HAND, only if 0060_buyers has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- DROPPED: the matching functions and the tables buyer_activities and buyers
-- — every customer record and its history. Export them first if they may be
-- needed (select * from public.buyers; select * from public.buyer_activities).
-- Run 0061's rollback first: submit_listing_enquiry writes these tables.
--
-- BEFORE RUNNING: deploy app code from before 0060.
--
begin;


drop function if exists public.match_listings_for_buyer(uuid);
drop function if exists public.match_buyers_for_listing(uuid);
drop function if exists app.listing_fits_buyer(text, bigint, text, integer, public.buyers);
drop table if exists public.buyer_activities;
drop table if exists public.buyers;

select public.assert_security_invariants();

commit;
