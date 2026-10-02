-- 0055_property_kinds.sql
--
-- New words in two vocabularies, and nothing else. The website (2026-10) says
-- what an office can hold in Lucent, and this file makes the database able to
-- hold it:
--
--   public.unit_type, for sale and for rent:
--     'building'  a whole building sold or let as one property
--     'farm'      a farm, sold with its own fields (area, water, trees)
--   public.unit_type, for the income a building earns beyond its units
--   (the website's "ancillary income"; 0057 keeps them out of the unit count,
--   the occupancy figures and the bill):
--     'billboard' a rooftop or façade sign let to an advertiser
--     'parking'   a parking space let on its own
--     'antenna'   a telecom antenna on the roof
--     'atm'       an ATM space
--     'vending'   a vending or kiosk space
--
--   public.expense_category, the operating costs the website names:
--     'lifts'      lift maintenance contracts
--     'generator'  the standby generator's diesel and servicing
--
-- WHY A FILE OF ITS OWN. Postgres cannot use an enum value inside the same
-- transaction that added it, and every migration here runs as one transaction
-- (live, migrate.ts; in the PGlite suite, one exec per file). 0031 avoided the
-- problem by turning an enum into text; 0041 added a value and compared it as
-- text. Here the values are simply added alone, so the files after this one
-- (0056 onwards) may name them like any other.
--
-- Idempotent: "add value if not exists" is a no-op on a second run.

alter type public.unit_type add value if not exists 'building';
alter type public.unit_type add value if not exists 'farm';
alter type public.unit_type add value if not exists 'billboard';
alter type public.unit_type add value if not exists 'parking';
alter type public.unit_type add value if not exists 'antenna';
alter type public.unit_type add value if not exists 'atm';
alter type public.unit_type add value if not exists 'vending';

alter type public.expense_category add value if not exists 'lifts';
alter type public.expense_category add value if not exists 'generator';

select public.assert_security_invariants();
