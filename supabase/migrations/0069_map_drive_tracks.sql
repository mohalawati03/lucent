-- 0069_map_drive_tracks.sql
--
-- DRIVE TRACKS on the Oman buildings map (founder, 2026-10-04): "a toggle to
-- track my route, so it saves where I drove and I know I already went down
-- that road and area." While the toggle is on, the phone records its GPS path;
-- every drive ever recorded is drawn under the pins, so the streets already
-- surveyed are visible at a glance and next week's drive goes elsewhere.
--
-- Same rules as 0067: Lucent's admin only, no org_id, reads through RLS,
-- writes through definer functions gated on app.require_affiliate_admin, and
-- every upload idempotent by an id the phone generated (the path is recorded
-- offline and sent by the outbox, possibly twice).
--
-- A drive is a TRACK; its path arrives in CHUNKS of up to 600 points, each
-- carrying its own bounding box, so the map asks for the chunks crossing the
-- view and nothing else. At 20 m between points a chunk is ~10 km of road; a
-- year of driving is a few thousand chunks. Points are [lng, lat] pairs.
-- Lower zooms receive every 2nd/4th/8th point — a road drawn at country scale
-- needs no 20-metre detail.
--
-- Idempotent throughout.

create table if not exists public.map_tracks (
  id          uuid primary key,
  started_at  timestamptz not null,
  ended_at    timestamptz not null,
  distance_m  integer not null default 0 check (distance_m >= 0),
  point_count integer not null default 0 check (point_count >= 0),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table if not exists public.map_track_chunks (
  id         uuid primary key,
  track_id   uuid not null references public.map_tracks(id) on delete cascade,
  seq        integer not null check (seq >= 0),
  points     jsonb not null check (jsonb_typeof(points) = 'array'
                                   and jsonb_array_length(points) between 2 and 600),
  min_lat    double precision not null,
  max_lat    double precision not null,
  min_lng    double precision not null,
  max_lng    double precision not null,
  started_at timestamptz not null,
  ended_at   timestamptz not null,
  distance_m integer not null default 0 check (distance_m >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint map_track_chunks_seq_unique unique (track_id, seq)
);

create index if not exists map_track_chunks_bbox_idx
  on public.map_track_chunks (min_lat, max_lat, min_lng, max_lng);
create index if not exists map_tracks_recent_idx
  on public.map_tracks (started_at desc) where deleted_at is null;

alter table public.map_tracks enable row level security;
alter table public.map_tracks force row level security;
alter table public.map_track_chunks enable row level security;
alter table public.map_track_chunks force row level security;

drop policy if exists map_tracks_platform_select on public.map_tracks;
create policy map_tracks_platform_select on public.map_tracks
  for select to authenticated using (app.is_platform_admin());
drop policy if exists map_track_chunks_platform_select on public.map_track_chunks;
create policy map_track_chunks_platform_select on public.map_track_chunks
  for select to authenticated using (app.is_platform_admin());

revoke all on public.map_tracks from anon, authenticated;
revoke all on public.map_track_chunks from anon, authenticated;
grant select (id, started_at, ended_at, distance_m, point_count, created_by, created_at, updated_at, deleted_at)
  on public.map_tracks to authenticated;
grant select (id, track_id, seq, points, min_lat, max_lat, min_lng, max_lng, started_at, ended_at,
              distance_m, created_at, updated_at)
  on public.map_track_chunks to authenticated;
grant all on public.map_tracks, public.map_track_chunks to service_role;

-- ── recording: one chunk at a time, from the outbox ─────────────────────────
--
-- p: { track_id, chunk_id, seq, started_at, ended_at, points: [[lng, lat], …] }
-- The chunk's box and length are computed here, from the points themselves.
create or replace function public.map_track_upload(p jsonb)
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_track   uuid := (p ->> 'track_id')::uuid;
  v_chunk   uuid := (p ->> 'chunk_id')::uuid;
  v_seq     integer := (p ->> 'seq')::integer;
  v_start   timestamptz := (p ->> 'started_at')::timestamptz;
  v_end     timestamptz := (p ->> 'ended_at')::timestamptz;
  v_points  jsonb := p -> 'points';
  v_n       integer;
  v_lat     double precision;
  v_lng     double precision;
  v_plat    double precision;
  v_plng    double precision;
  v_min_lat double precision;
  v_max_lat double precision;
  v_min_lng double precision;
  v_max_lng double precision;
  v_dist    double precision := 0;
  v_actor   uuid := auth.uid();
  v_new     boolean;
  i         integer;
begin
  perform app.require_affiliate_admin(true);

  if v_track is null or v_chunk is null or v_seq is null or v_start is null or v_end is null
     or jsonb_typeof(v_points) is distinct from 'array' then
    raise exception 'a track chunk needs its ids, its times and its points' using errcode = 'check_violation';
  end if;
  v_n := jsonb_array_length(v_points);
  if v_n < 2 or v_n > 600 then
    raise exception 'a track chunk holds 2 to 600 points' using errcode = 'check_violation';
  end if;
  if v_end < v_start then
    v_end := v_start;
  end if;

  for i in 0 .. v_n - 1 loop
    v_lng := (v_points -> i ->> 0)::double precision;
    v_lat := (v_points -> i ->> 1)::double precision;
    if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
      raise exception 'point % is not a position', i using errcode = 'check_violation';
    end if;
    v_min_lat := least(coalesce(v_min_lat, v_lat), v_lat);
    v_max_lat := greatest(coalesce(v_max_lat, v_lat), v_lat);
    v_min_lng := least(coalesce(v_min_lng, v_lng), v_lng);
    v_max_lng := greatest(coalesce(v_max_lng, v_lng), v_lng);
    if i > 0 then
      v_dist := v_dist + 2 * 6371000 * asin(sqrt(
        power(sin(radians(v_lat - v_plat) / 2), 2)
        + cos(radians(v_plat)) * cos(radians(v_lat)) * power(sin(radians(v_lng - v_plng) / 2), 2)));
    end if;
    v_plat := v_lat;
    v_plng := v_lng;
  end loop;

  if v_actor is not null and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;

  insert into public.map_tracks (id, started_at, ended_at, created_by)
  values (v_track, v_start, v_end, v_actor)
  on conflict (id) do nothing;

  insert into public.map_track_chunks
    (id, track_id, seq, points, min_lat, max_lat, min_lng, max_lng, started_at, ended_at, distance_m)
  values
    (v_chunk, v_track, v_seq, v_points, v_min_lat, v_max_lat, v_min_lng, v_max_lng, v_start, v_end,
     round(v_dist)::integer)
  on conflict (id) do nothing;
  v_new := found;

  if v_new then
    update public.map_tracks
       set started_at  = least(started_at, v_start),
           ended_at    = greatest(ended_at, v_end),
           distance_m  = distance_m + round(v_dist)::integer,
           point_count = point_count + v_n,
           updated_at  = now()
     where id = v_track;
  end if;

  return jsonb_build_object('track_id', v_track, 'chunk_id', v_chunk, 'created', v_new,
                            'distance_m', round(v_dist)::integer);
end
$fn$;

revoke all on function public.map_track_upload(jsonb) from public, anon;
grant execute on function public.map_track_upload(jsonb) to authenticated, service_role;

-- ── reading: the driven roads crossing the view ─────────────────────────────
--
-- Zoom in the 256-px numbering, like map_viewport. Returns
-- { lines: [ [[lng, lat], …], … ] }, newest drives first, at most 3,000 chunks,
-- thinned at lower zooms (first and last point always kept, so chunks still
-- meet end to end).
create or replace function public.map_tracks_viewport(
  p_west  double precision,
  p_south double precision,
  p_east  double precision,
  p_north double precision,
  p_zoom  integer
) returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_step integer := case when coalesce(p_zoom, 0) >= 14 then 1
                         when p_zoom >= 12 then 2
                         when p_zoom >= 10 then 4
                         else 8 end;
begin
  perform app.require_affiliate_admin(false);
  if p_west is null or p_south is null or p_east is null or p_north is null then
    return jsonb_build_object('lines', '[]'::jsonb);
  end if;
  return jsonb_build_object('lines', coalesce((
    select jsonb_agg(line)
      from (
        select (select jsonb_agg(pt order by ord)
                  from jsonb_array_elements(c.points) with ordinality as e(pt, ord)
                 where (ord - 1) % v_step = 0 or ord = jsonb_array_length(c.points)) as line
          from public.map_track_chunks c
          join public.map_tracks t on t.id = c.track_id and t.deleted_at is null
         where c.max_lat >= p_south and c.min_lat <= p_north
           and c.max_lng >= p_west and c.min_lng <= p_east
         order by c.started_at desc
         limit 3000
      ) x
  ), '[]'::jsonb));
end
$fn$;

revoke all on function public.map_tracks_viewport(double precision, double precision, double precision, double precision, integer) from public, anon;
grant execute on function public.map_tracks_viewport(double precision, double precision, double precision, double precision, integer) to authenticated, service_role;

-- ── the drives, as a list (the menu's "my drives") ──────────────────────────
create or replace function public.map_tracks_list(p_limit integer default 20)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(false);
  return jsonb_build_object(
    'drives', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'started_at', t.started_at, 'ended_at', t.ended_at,
                                          'distance_m', t.distance_m, 'points', t.point_count)
                       order by t.started_at desc)
        from (select * from public.map_tracks where deleted_at is null
               order by started_at desc
               limit least(greatest(coalesce(p_limit, 20), 1), 200)) t
    ), '[]'::jsonb),
    'total_m', (select coalesce(sum(distance_m), 0) from public.map_tracks where deleted_at is null),
    'count', (select count(*) from public.map_tracks where deleted_at is null)
  );
end
$fn$;

revoke all on function public.map_tracks_list(integer) from public, anon;
grant execute on function public.map_tracks_list(integer) to authenticated, service_role;

-- A drive recorded by mistake (a family trip with the toggle left on) comes
-- off the map; kept, never erased.
create or replace function public.map_track_delete(p_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  perform app.require_affiliate_admin(true);
  update public.map_tracks set deleted_at = now(), updated_at = now()
   where id = p_id and deleted_at is null;
end
$fn$;

revoke all on function public.map_track_delete(uuid) from public, anon;
grant execute on function public.map_track_delete(uuid) to authenticated, service_role;

select public.install_updated_at_triggers();
select public.assert_security_invariants();
