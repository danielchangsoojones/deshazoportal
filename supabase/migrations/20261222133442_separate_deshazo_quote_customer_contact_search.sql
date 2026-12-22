create function private.search_deshazo_quote_customers(p_quote_id uuid, p_query text, p_mode text)
returns table (
  customer_number text, customer_name text, customer_location text, customer_address text,
  contact_name text, contact_email text, contact_phone text
)
language sql stable security definer set search_path = ''
as $$
  with quote as (
    select item.branch_code, lower(btrim(p_query)) as search_term
    from public.jobs_quoting_items as item
    where item.id = p_quote_id
      and p_mode in ('customer', 'contact')
      and char_length(btrim(p_query)) between 1 and 200
      and (select auth.uid()) is not null
      and private.can_access_deshazo_quote_branch(item.branch_code, item.user_id, item.uploaded_by_user_id)
  ), branch_work as (
    -- Resolve legacy customer IDs once per work order so the directory join uses equality.
    select work.*, coalesce(work.directory_customer_number, legacy.customer_number) as linked_customer_number
    from quote
    join public.deshazo_external_work_orders as work
      on private.deshazo_work_order_branch(work.service_location_name) = quote.branch_code
    left join public.deshazo_customer_directory as legacy
      on work.directory_customer_number is null and work.customer_id = legacy.source_customer_id
  ), matches as (
    select directory.customer_number, directory.customer_name,
      nullif(btrim(work.customer_location_name), '') as customer_location,
      coalesce(
        nullif(concat_ws(', ',
          nullif(btrim(work.raw_payload #>> '{customerLocation,shipToAddress1}'), ''),
          nullif(btrim(work.raw_payload #>> '{customerLocation,shipToAddress2}'), ''),
          nullif(btrim(work.raw_payload #>> '{customerLocation,shipToAddress3}'), ''),
          nullif(concat_ws(' ',
            nullif(btrim(work.raw_payload #>> '{customerLocation,shipToCity}'), ''),
            nullif(btrim(work.raw_payload #>> '{customerLocation,shipToState}'), ''),
            nullif(btrim(work.raw_payload #>> '{customerLocation,shipToZipCode}'), '')
          ), '')
        ), ''),
        nullif(btrim(work.raw_payload ->> 'customerAddress'), ''),
        nullif(btrim(work.raw_payload ->> 'billToAddress'), ''),
        nullif(concat_ws(', ',
          nullif(btrim(work.raw_payload ->> 'billToAddress1'), ''),
          nullif(btrim(work.raw_payload ->> 'billToAddress2'), ''),
          nullif(btrim(work.raw_payload ->> 'billToAddress3'), ''),
          nullif(concat_ws(' ', nullif(btrim(work.bill_to_city), ''), nullif(btrim(work.bill_to_state), ''),
            nullif(btrim(work.bill_to_zip_code), '')), '')
        ), '')
      ) as customer_address,
      nullif(btrim(contact.name), '') as contact_name,
      nullif(btrim(contact.email), '') as contact_email,
      nullif(btrim(contact.phone), '') as contact_phone,
      work.customer_location_id, contact.id as contact_id, work.source_updated_at, work.work_order_id,
      (lower(directory.customer_number) = quote.search_term
        or directory.source_customer_id::text is not distinct from quote.search_term) as exact_id
    from quote
    cross join public.deshazo_customer_directory as directory
    left join branch_work as work on work.linked_customer_number = directory.customer_number
    left join public.deshazo_integru_customer as contact
      on p_mode = 'contact' and contact.id = work.deshazo_integru_customer_id
    where (p_mode = 'customer' and (
      strpos(lower(directory.customer_name), quote.search_term) > 0
      or strpos(lower(directory.customer_number), quote.search_term) > 0
      or directory.source_customer_id::text = quote.search_term
      or strpos(lower(work.customer_location_name), quote.search_term) > 0
    )) or (p_mode = 'contact' and (
      strpos(lower(contact.name), quote.search_term) > 0
      or strpos(lower(contact.email), quote.search_term) > 0
    ))
  ), ranked as (
    select matches.*,
      row_number() over (
        partition by matches.customer_number, matches.customer_location_id,
          case when matches.customer_location_id is null then lower(matches.customer_location) end,
          case when matches.customer_location_id is null then lower(matches.customer_address) end,
          case when p_mode = 'contact' then matches.contact_id end
        order by matches.source_updated_at desc nulls last, matches.work_order_id desc
      ) as option_rank
    from matches
  )
  select ranked.customer_number, ranked.customer_name, ranked.customer_location,
    ranked.customer_address,
    case when p_mode = 'contact' then ranked.contact_name end,
    case when p_mode = 'contact' then ranked.contact_email end,
    case when p_mode = 'contact' then ranked.contact_phone end
  from ranked
  where ranked.option_rank = 1
  order by case when p_mode = 'customer' then ranked.exact_id end desc,
    case when p_mode = 'contact' then lower(ranked.contact_name) end, lower(ranked.customer_name), ranked.customer_number,
    lower(ranked.customer_location), lower(ranked.contact_name), ranked.work_order_id desc
  limit 51;
$$;

create function public.search_deshazo_quote_customers(p_quote_id uuid, p_query text, p_mode text)
returns table (
  customer_number text, customer_name text, customer_location text, customer_address text,
  contact_name text, contact_email text, contact_phone text
)
language sql stable security invoker set search_path = ''
as $$ select * from private.search_deshazo_quote_customers(p_quote_id, p_query, p_mode); $$;

revoke all on function private.search_deshazo_quote_customers(uuid, text, text),
  public.search_deshazo_quote_customers(uuid, text, text) from public, anon, authenticated;
grant execute on function private.search_deshazo_quote_customers(uuid, text, text),
  public.search_deshazo_quote_customers(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
