-- ROLLBACK for 0054_daily_backups.sql
--
-- Run BY HAND, only if 0054 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- DROPPED: public.backup_tables(), public.backup_table_json(text).
--
-- LEFT IN PLACE, on purpose: the private `backups` bucket and the files in
-- it. They are the backups; delete them from the Storage dashboard if they
-- must go.
--
-- BEFORE RUNNING: remove /api/cron/backup from apps/app/vercel.json, and the
-- SLA's "backed up every day, kept for 30 days" stops being true — change it.

drop function if exists public.backup_table_json(text);
drop function if exists public.backup_tables();

select public.assert_security_invariants();
