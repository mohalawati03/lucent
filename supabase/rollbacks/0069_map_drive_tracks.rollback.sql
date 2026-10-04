-- ROLLBACK for 0069_map_drive_tracks.sql
--
-- Run BY HAND, only if 0069 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- DROPPED (0069 created them): map_track_upload, map_tracks_viewport,
-- map_tracks_list, map_track_delete.
--
-- LEFT IN PLACE, on purpose: the tables map_tracks and map_track_chunks —
-- the founder's recorded drives are survey data, and with the functions gone
-- no client can reach or write them (no client write grant; the read policy is
-- the admin's alone). Drop them by hand only if the drives are to be destroyed.
--
-- BEFORE RUNNING: deploy the platform without the drive-track toggle in the
-- same release.

drop function if exists public.map_track_upload(jsonb);
drop function if exists public.map_tracks_viewport(double precision, double precision, double precision, double precision, integer);
drop function if exists public.map_tracks_list(integer);
drop function if exists public.map_track_delete(uuid);

select public.assert_security_invariants();
