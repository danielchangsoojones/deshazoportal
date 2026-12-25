alter table public.deshazo_quote_msa_items
  add column if not exists branches text[] not null default '{}'::text[];

-- Settings items use explicit branch tags. Imported items keep their automatic assignments.
create or replace function private.set_editable_inspection_menu_item_branches()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.managed_in_settings and cardinality(coalesce(new.branches, '{}'::text[])) = 0 then
    new.branches := private.deshazo_branches_for_user(new.user_id);
  end if;
  return new;
end;
$$;

create function private.list_deshazo_quote_menu_customer_branches(p_customer_number text)
returns table (code text, name text)
language sql stable security definer set search_path = ''
as $$
  with locations as (
    select work.service_location_name as label, count(*) as occurrences
    from public.deshazo_customer_directory as customer
    join public.deshazo_external_work_orders as work
      on work.directory_customer_number = customer.customer_number
      or (work.directory_customer_number is null and work.customer_id = customer.source_customer_id)
    where (select auth.uid()) is not null
      and customer.customer_number = p_customer_number
    group by work.service_location_name
  ), parsed as (
    select private.deshazo_work_order_branch(label) as code,
      btrim(regexp_replace(btrim(label), '^(?:branch[[:space:]]+[0-9]{1,3}|[0-9]{3})', '', 'i'), ' -–:') as name,
      occurrences
    from locations
  )
  select distinct on (code) code, name
  from parsed
  where code is not null
  order by code, (name <> '') desc, occurrences desc, name;
$$;

create function public.list_deshazo_quote_menu_customer_branches(p_customer_number text)
returns table (code text, name text)
language sql stable security invoker set search_path = ''
as $$
  select * from private.list_deshazo_quote_menu_customer_branches(p_customer_number);
$$;

revoke all on function private.list_deshazo_quote_menu_customer_branches(text),
  public.list_deshazo_quote_menu_customer_branches(text) from public, anon, authenticated;
grant execute on function private.list_deshazo_quote_menu_customer_branches(text),
  public.list_deshazo_quote_menu_customer_branches(text) to authenticated;

notify pgrst, 'reload schema';
