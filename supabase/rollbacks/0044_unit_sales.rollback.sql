-- ROLLBACK for 0044_unit_sales.sql
--
-- Run BY HAND, only if 0044 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does, object by object:
--
-- DROPPED OUTRIGHT (0044 created them; nothing older to restore):
--   public.unit_sale_installments, public.unit_sale_offers,
--   public.unit_sale_listings — the tables, with their policies, triggers and
--     grants, which go with the table.
--   public.accept_sale_offer(uuid)
--   public.generate_sale_installments(uuid, jsonb)
--   public.record_sale_installment_payment(uuid, bigint)
--   public.complete_unit_sale(uuid, bigint, uuid)
--   public.next_sale_number(uuid), public.assign_sale_number(),
--     public.freeze_sale_number()
--   the sold_at / sold_price_baisa / sale_listing_id columns on units, and the
--     sale_enabled column on buildings, with the column grants that named them
--     (dropping the column drops the grant).
--
-- LEFT IN PLACE, DELIBERATELY:
--   org_settings.sale_prefix / sale_next_number — harmless per convention: two
--     unused numbering columns with their defaults, off every client write
--     grant, that no dropped object depends on. Dropping them destroys the
--     counter state of any org that listed a unit; there is nothing to gain.
--
-- ORDER: the units FK (sale_listing_id -> unit_sale_listings) is dropped with
-- its column before the listings table, and installments/offers (children of
-- listings) drop before their parent.

-- ── the unit and building markers ───────────────────────────────────────────

alter table public.units
  drop column if exists sale_listing_id,
  drop column if exists sold_price_baisa,
  drop column if exists sold_at;

alter table public.buildings
  drop column if exists sale_enabled;

-- ── the RPCs ────────────────────────────────────────────────────────────────

drop function if exists public.complete_unit_sale(uuid, bigint, uuid);
drop function if exists public.record_sale_installment_payment(uuid, bigint);
drop function if exists public.generate_sale_installments(uuid, jsonb);
drop function if exists public.accept_sale_offer(uuid);

-- ── the tables (children first) ─────────────────────────────────────────────

drop table if exists public.unit_sale_installments;
drop table if exists public.unit_sale_offers;
drop table if exists public.unit_sale_listings;

-- ── the numbering machinery ─────────────────────────────────────────────────

drop function if exists public.assign_sale_number();
drop function if exists public.freeze_sale_number();
drop function if exists public.next_sale_number(uuid);

-- ── self-check ──────────────────────────────────────────────────────────────
select public.assert_security_invariants();
