# Rollbacks

These are NOT migrations and must never sit in `supabase/migrations/`.

Anything in that folder is applied, in filename order, by `supabase db push` and
by every other migration runner. A rollback left there would be applied as part
of a normal deploy — undoing the very change shipped beside it, silently, on
production.

Each file here undoes exactly one migration and is run BY HAND, only when that
migration has to be reverted.
