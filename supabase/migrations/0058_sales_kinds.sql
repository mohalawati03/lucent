-- 0058_sales_kinds.sql
--
-- New words in two vocabularies, alone in their file for 0055's reason: an
-- enum value cannot be used in the transaction that adds it, and the files
-- after this one (0059 onwards) use these.
--
--   public.invitation_role
--     'developer_portal'  a developer's login to the shared availability grid
--                         (0062), invited and accepted exactly like an owner's
--                         or a tenant's portal login
--
--   public.document_category
--     'kroki'             the site sketch every Omani plot carries
--     'title_deed'        the ownership deed (mulkiya)
--
-- Idempotent: "add value if not exists".

alter type public.invitation_role add value if not exists 'developer_portal';

alter type public.document_category add value if not exists 'kroki';
alter type public.document_category add value if not exists 'title_deed';

select public.assert_security_invariants();
