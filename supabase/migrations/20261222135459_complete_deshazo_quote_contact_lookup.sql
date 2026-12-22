create table public.deshazo_work_order_customer_contacts (
  work_order_id bigint primary key references public.deshazo_external_work_orders(work_order_id) on delete cascade,
  contacts jsonb not null check (jsonb_typeof(contacts) = 'array')
);

alter table public.deshazo_work_order_customer_contacts enable row level security;
revoke all on public.deshazo_work_order_customer_contacts from public, anon, authenticated;
grant select, insert, update on public.deshazo_work_order_customer_contacts to service_role;

create function private.search_deshazo_quote_contacts(
  p_quote_id uuid, p_query text, p_customer_number text, p_customer_name text,
  p_location text, p_offset integer
)
returns table (
  customer_number text, customer_name text, customer_location text, customer_address text,
  contact_name text, contact_email text, contact_phone text
)
language sql stable security definer set search_path = ''
as $$
  with quote as (
    select array_append(private.deshazo_branches_for_user((select auth.uid())), item.branch_code) as branches,
      lower(btrim(coalesce(p_query, ''))) as search_term
    from public.jobs_quoting_items as item
    where item.id = p_quote_id
      and (select auth.uid()) is not null
      and private.can_access_deshazo_quote_branch(item.branch_code, item.user_id, item.uploaded_by_user_id)
      and char_length(coalesce(p_query, '')) <= 200
      and (nullif(btrim(p_query), '') is not null or p_customer_number is not null or p_customer_name is not null)
  ), work as (
    select orders.*, quote.search_term, coalesce(orders.directory_customer_number, legacy.customer_number) as customer_number
    from quote
    join public.deshazo_external_work_orders as orders
      on private.deshazo_work_order_branch(orders.service_location_name) = any(quote.branches)
    left join public.deshazo_customer_directory as legacy
      on orders.directory_customer_number is null and orders.customer_id = legacy.source_customer_id
  ), matches as (
    select directory.customer_number, directory.customer_name, nullif(btrim(work.customer_location_name), '') as customer_location,
      contact.name as contact_name, contact.email as contact_email, contact.phone as contact_phone,
      work.customer_location_id, work.source_updated_at, work.work_order_id
    from work
    join public.deshazo_customer_directory as directory on directory.customer_number = work.customer_number
    left join public.deshazo_work_order_customer_contacts as snapshot on snapshot.work_order_id = work.work_order_id
    left join public.deshazo_integru_customer as legacy_contact on legacy_contact.id = work.deshazo_integru_customer_id
      and snapshot.work_order_id is null
    cross join lateral jsonb_to_recordset(coalesce(snapshot.contacts,
      jsonb_build_array(jsonb_build_object('name', legacy_contact.name, 'email', legacy_contact.email, 'phone', legacy_contact.phone))
    )) as contact(name text, email text, phone text)
    where (p_customer_number is null or directory.customer_number = p_customer_number)
      and (p_customer_number is not null or p_customer_name is null or lower(directory.customer_name) = lower(btrim(p_customer_name)))
      and coalesce(contact.name, contact.email, contact.phone) is not null
      and (work.search_term = '' or strpos(lower(contact.name), work.search_term) > 0
        or strpos(lower(contact.email), work.search_term) > 0)
  ), ranked as (
    select matches.*, row_number() over (
      partition by matches.customer_number, matches.customer_location_id,
        case when matches.customer_location_id is null then lower(matches.customer_location) end,
        coalesce(lower(matches.contact_email), lower(concat_ws('|', matches.contact_name, matches.contact_phone)))
      order by matches.source_updated_at desc nulls last, matches.work_order_id desc
    ) as option_rank
    from matches
  )
  select ranked.customer_number, ranked.customer_name, ranked.customer_location, null::text,
    ranked.contact_name, ranked.contact_email, ranked.contact_phone
  from ranked
  where ranked.option_rank = 1
  order by (lower(ranked.customer_location) = lower(btrim(p_location))) desc nulls last,
    lower(ranked.contact_name), ranked.customer_number, lower(ranked.customer_location),
    ranked.contact_email, ranked.contact_phone, ranked.customer_location_id, ranked.work_order_id
  limit 51 offset greatest(coalesce(p_offset, 0), 0);
$$;

create function public.search_deshazo_quote_contacts(
  p_quote_id uuid, p_query text, p_customer_number text, p_customer_name text,
  p_location text, p_offset integer
)
returns table (
  customer_number text, customer_name text, customer_location text, customer_address text,
  contact_name text, contact_email text, contact_phone text
)
language sql stable security invoker set search_path = ''
as $$
  select * from private.search_deshazo_quote_contacts(p_quote_id, p_query, p_customer_number, p_customer_name, p_location, p_offset);
$$;

revoke all on function private.search_deshazo_quote_contacts(uuid, text, text, text, text, integer),
  public.search_deshazo_quote_contacts(uuid, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function private.search_deshazo_quote_contacts(uuid, text, text, text, text, integer),
  public.search_deshazo_quote_contacts(uuid, text, text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
