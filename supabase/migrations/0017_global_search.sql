-- 0017_global_search.sql
--
-- Step 6b, global search (§8.11). The Cmd/Ctrl+K palette: office staff answer the
-- phone and must find a tenant by name, phone or unit number in under two seconds,
-- and the first results must land inside the 150 ms budget (§13). This adds the
-- one query behind the palette, as a SINGLE round trip across the six searchable
-- entity types: tenants, units, buildings, owners, contracts, and cheque numbers.
--
-- ── why SECURITY INVOKER, and why it is non-negotiable here ──────────────────
--
-- Search must return only what the caller may already read, and that boundary is
-- the RLS the earlier migrations already enforce, not anything re-implemented in
-- this function. An INVOKER function runs as the calling role (`authenticated`)
-- with the caller's auth.uid(), so every table read inside it is filtered by that
-- table's policies exactly as a direct select would be:
--   * cross-org isolation is automatic — a caller only ever matches their own
--     organisation's rows (§4), with no org argument this function could be lied
--     to about (§15);
--   * the financial boundary is automatic — after 0011 a STAFF member holds no
--     SELECT policy on public.cheques, so the cheques branch below returns them
--     zero rows and a staff phone search never surfaces a cheque. No role check in
--     this file makes that happen; RLS does, and INVOKER is what keeps RLS in the
--     path. A SECURITY DEFINER search would run as the table owner (who bypasses
--     RLS) and leak every org's cheques to every staff member — which is exactly
--     why this must never become DEFINER.
--
-- ── why ILIKE over the granted columns, and NOT the 0005 search_tsv/FTS ───────
--
-- 0005 built a `search_tsv` full-text column on each of these tables, and the
-- obvious design is `search_tsv @@ to_tsquery(...)`. It cannot be used here, and
-- the reason is a security one worth stating: 0006 deliberately WITHHOLDS
-- search_tsv from `authenticated` on tenants, owners, units and buildings, because
-- that vector is generated from civil_id, passport_number, and the office's
-- utility/municipality account numbers — the very columns §15 hides from Staff —
-- and a tsvector prints its lexemes back as plain text. Granting search_tsv to
-- make FTS work would hand every staff token a civil ID and passport number in
-- lexeme form, defeating the masking the sensitive-column views exist to enforce.
-- An INVOKER function is bound by that same withholding: it simply cannot read the
-- column, by design.
--
-- So this searches the columns a client IS granted, and matches them with ILIKE
-- '%q%'. Those are precisely the two-second-lookup fields — a person's name in
-- either script, their phone, a unit / contract / cheque number — and 0005's
-- pg_trgm GIN indexes (tenants/owners name_en, name_ar, phone; units.unit_number;
-- contracts.contract_number; cheques.cheque_number) answer exactly this ILIKE, so
-- it stays index-backed on the live database. (The PGlite test harness ships no
-- pg_trgm; ILIKE returns the same rows there without the index, and per-org row
-- counts are small enough that the scan is well within budget either way.) This is
-- literal substring matching: it finds a stored name that CONTAINS what was typed,
-- in either script, but it does NOT fold Arabic orthographic variants (a search for
-- فاطمه will not reach a stored فاطمة). Variant-insensitive matching would need a
-- normalisation step (unaccent or a custom fold), not merely the index, and is a
-- deliberate future enhancement, not a claim made here. Nothing PII-bearing is
-- matched and nothing PII-bearing is returned, only the name or number the office
-- would read off a list anyway.
--
-- Ranking favours a prefix hit on the item's own primary field (a name, a unit
-- number) over a buried substring, so the person whose name STARTS with what was
-- typed sits at the top of their group. Results are grouped by `kind` and the
-- function caps each branch at p_limit so no single crowded type starves the round
-- trip. p_locale only chooses name_en vs name_ar for the label — presentation, not
-- scope — so it is safe as a plain argument; Western digits and money formatting
-- stay at the app's presentation layer (lib/format.ts) and this returns raw text.
--
-- Must go to live: the step-6b search palette calls this RPC.

create or replace function public.global_search(
  p_query  text,
  p_locale text default 'en',
  p_limit  int  default 6
) returns table (
  kind     text,
  id       uuid,
  label    text,
  sublabel text,
  rank     real
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_raw    text    := btrim(coalesce(p_query, ''));
  v_ar     boolean := (p_locale = 'ar');
  v_limit  int     := least(greatest(coalesce(p_limit, 6), 1), 20);
  v_like   text;
  v_prefix text;
begin
  -- Under two characters there is nothing worth a scan, and the palette shows
  -- "Recently viewed" instead until the second keystroke.
  if char_length(v_raw) < 2 then
    return;
  end if;

  -- ILIKE patterns, with the LIKE metacharacters in the user's text escaped
  -- (backslash first, so the escapes it introduces are not themselves re-escaped).
  v_prefix := replace(replace(replace(v_raw, '\', '\\'), '%', '\%'), '_', '\_');
  v_like   := '%' || v_prefix || '%';
  v_prefix := v_prefix || '%';

  return query
  ( select 'tenant'::text as kind,
           t.id as id,
           (case when v_ar then coalesce(nullif(btrim(t.name_ar), ''), t.name_en)
                 else t.name_en end) as label,
           t.phone as sublabel,
           ( case when t.name_en ilike v_prefix
                    or coalesce(t.name_ar, '') ilike v_prefix then 2.0 else 0 end
             + 1.0 )::real as rank
      from public.tenants t
     where t.deleted_at is null
       and ( t.name_en ilike v_like
             or t.name_ar ilike v_like
             or t.phone   ilike v_like
             or t.email   ilike v_like )
     order by rank desc, label asc
     limit v_limit )

  union all

  ( select 'unit'::text as kind,
           u.id as id,
           u.unit_number as label,
           (case when v_ar then coalesce(nullif(btrim(b.name_ar), ''), b.name_en)
                 else b.name_en end) as sublabel,
           ( case when u.unit_number ilike v_prefix then 2.0 else 0 end
             + 1.0 )::real as rank
      from public.units u
      left join public.buildings b
        on b.id = u.building_id and b.deleted_at is null
     where u.deleted_at is null
       and u.unit_number ilike v_like
     order by rank desc, label asc
     limit v_limit )

  union all

  ( select 'building'::text as kind,
           b.id as id,
           (case when v_ar then coalesce(nullif(btrim(b.name_ar), ''), b.name_en)
                 else b.name_en end) as label,
           b.area as sublabel,
           ( case when b.name_en ilike v_prefix
                    or coalesce(b.name_ar, '') ilike v_prefix then 2.0 else 0 end
             + 1.0 )::real as rank
      from public.buildings b
     where b.deleted_at is null
       and ( b.name_en ilike v_like
             or b.name_ar ilike v_like
             or b.area    ilike v_like )
     order by rank desc, label asc
     limit v_limit )

  union all

  ( select 'owner'::text as kind,
           o.id as id,
           (case when v_ar then coalesce(nullif(btrim(o.name_ar), ''), o.name_en)
                 else o.name_en end) as label,
           o.phone as sublabel,
           ( case when o.name_en ilike v_prefix
                    or coalesce(o.name_ar, '') ilike v_prefix then 2.0 else 0 end
             + 1.0 )::real as rank
      from public.owners o
     where o.deleted_at is null
       and ( o.name_en   ilike v_like
             or o.name_ar   ilike v_like
             or o.phone     ilike v_like
             or o.email     ilike v_like
             or o.cr_number ilike v_like )
     order by rank desc, label asc
     limit v_limit )

  union all

  ( select 'contract'::text as kind,
           c.id as id,
           c.contract_number as label,
           (case when v_ar then coalesce(nullif(btrim(te.name_ar), ''), te.name_en)
                 else te.name_en end) as sublabel,
           ( case when c.contract_number ilike v_prefix then 2.0 else 0 end
             + 1.0 )::real as rank
      from public.contracts c
      left join public.tenants te
        on te.id = c.tenant_id and te.deleted_at is null
     where c.deleted_at is null
       and ( c.contract_number   ilike v_like
             or c.attestation_number ilike v_like )
     order by rank desc, label asc
     limit v_limit )

  union all

  -- Cheques last, and only for a caller RLS lets read them: staff hold no SELECT
  -- policy here (0011), so this branch is empty for them and a staff phone search
  -- never surfaces a cheque. INVOKER is what makes that true with no role check.
  ( select 'cheque'::text as kind,
           ch.id as id,
           ch.cheque_number as label,
           ch.bank_name as sublabel,
           ( case when ch.cheque_number ilike v_prefix then 2.0 else 0 end
             + 1.0 )::real as rank
      from public.cheques ch
     where ch.deleted_at is null
       and ( ch.cheque_number ilike v_like
             or ch.bank_name    ilike v_like
             or ch.account_name ilike v_like )
     order by rank desc, label asc
     limit v_limit );
end
$fn$;

-- INVOKER, but the house rule still holds: no function offers itself to PUBLIC.
-- anon never searches (the palette lives behind the staff shell); authenticated
-- and the service role may call it, and RLS decides what either one gets back.
revoke all on function public.global_search(text, text, int) from public;
grant execute on function public.global_search(text, text, int)
  to authenticated, service_role;

-- No new table, no new grant surface, no definer: this adds one INVOKER function
-- and nothing else. Re-run the full self-check anyway, so 0017 is on the same
-- footing as every migration before it.
select public.assert_security_invariants();
