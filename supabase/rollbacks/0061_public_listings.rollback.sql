-- ROLLBACK for 0061_public_listings.sql
--
-- Run BY HAND, only if 0061_public_listings has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- DROPPED: public.public_listings, public.public_listing,
-- public.submit_listing_enquiry, app.listing_yield_percent. The listings
-- site stops serving; customers and enquiries already filed stay.
--
-- BEFORE RUNNING: deploy app code from before 0061.
--
begin;


drop function if exists public.submit_listing_enquiry(uuid, uuid, text, text, text);
drop function if exists public.public_listing(uuid, text);
drop function if exists public.public_listings(uuid);
drop function if exists app.listing_yield_percent(uuid, bigint);

select public.assert_security_invariants();

commit;
