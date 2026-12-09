-- Deduplicate source names before normalizing them. The authenticated role can
-- already read all three source tables, and the cache stores only portal slugs.
create schema if not exists portal_directory_private;
revoke all on schema portal_directory_private from public, anon;
grant usage on schema portal_directory_private to authenticated;

create materialized view portal_directory_private.customer_portal_slugs as
with customers as materialized (
 select customer from public.deshazo_external_work_orders where customer is not null
 union select customer from public.deshazo_external_sync_checkpoints where customer is not null
 union select customer from public.deshazo_external_sync_runs where customer is not null
), slugs as (
 select trim(both '-' from regexp_replace(lower(customer), '[^a-z0-9-]+', '-', 'g')) as slug from customers
)
select distinct slug from slugs where slug not in ('', 'legacy');

create unique index customer_portal_slugs_slug_idx
  on portal_directory_private.customer_portal_slugs (slug);
analyze portal_directory_private.customer_portal_slugs;

revoke all on portal_directory_private.customer_portal_slugs from public, anon;
grant select on portal_directory_private.customer_portal_slugs to authenticated;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule(
  'refresh-deshazo-customer-portals',
  '7,22,37,52 * * * *',
  'refresh materialized view concurrently portal_directory_private.customer_portal_slugs'
);

create or replace view public.deshazo_customer_portals
with (security_invoker = true)
as
select slug from portal_directory_private.customer_portal_slugs;
