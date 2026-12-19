create function private.lookup_deshazo_blank_quote_customer(p_quote_id uuid, p_customer_id text)
returns table (
  customer_number text, customer_name text, customer_address text,
  contact_name text, contact_email text, contact_phone text
)
language sql stable security definer set search_path = ''
as $$
  with quote as (
    select item.branch_code
    from public.jobs_quoting_items as item
    where item.id = p_quote_id
      and item.split_type = 'blank_quote'
      and (select auth.uid()) is not null
      and private.can_access_deshazo_quote_branch(item.branch_code, item.user_id, item.uploaded_by_user_id)
  ), customer as (
    select directory.customer_number, directory.customer_name, directory.source_customer_id
    from public.deshazo_customer_directory as directory
    where char_length(btrim(p_customer_id)) between 1 and 200
      and (lower(directory.customer_number) = lower(btrim(p_customer_id))
        or directory.source_customer_id::text = btrim(p_customer_id))
    order by (directory.customer_number = btrim(p_customer_id)) desc,
      (lower(directory.customer_number) = lower(btrim(p_customer_id))) desc, directory.customer_number
    limit 1
  )
  select customer.customer_number, customer.customer_name,
    coalesce(
      nullif(btrim(work.raw_payload ->> 'customerAddress'), ''),
      nullif(btrim(work.raw_payload ->> 'billToAddress'), ''),
      nullif(concat_ws(', ',
        nullif(btrim(work.raw_payload ->> 'billToAddress1'), ''),
        nullif(btrim(work.raw_payload ->> 'billToAddress2'), ''),
        nullif(btrim(work.raw_payload ->> 'billToAddress3'), ''),
        nullif(concat_ws(' ', nullif(btrim(work.bill_to_city), ''), nullif(btrim(work.bill_to_state), ''),
          nullif(btrim(work.bill_to_zip_code), '')), '')
      ), '')
    ),
    contact.name, contact.email, contact.phone
  from quote cross join customer
  left join lateral (
    select work.raw_payload, work.bill_to_city, work.bill_to_state, work.bill_to_zip_code,
      work.deshazo_integru_customer_id
    from public.deshazo_external_work_orders as work
    where (work.directory_customer_number = customer.customer_number
      or (work.directory_customer_number is null and work.customer_id = customer.source_customer_id))
      and private.deshazo_work_order_branch(work.service_location_name) = quote.branch_code
    order by work.source_updated_at desc nulls last, work.work_order_id desc
    limit 1
  ) as work on true
  left join public.deshazo_integru_customer as contact on contact.id = work.deshazo_integru_customer_id;
$$;

create function public.lookup_deshazo_blank_quote_customer(p_quote_id uuid, p_customer_id text)
returns table (
  customer_number text, customer_name text, customer_address text,
  contact_name text, contact_email text, contact_phone text
)
language sql stable security invoker set search_path = ''
as $$ select * from private.lookup_deshazo_blank_quote_customer(p_quote_id, p_customer_id); $$;

revoke all on function private.lookup_deshazo_blank_quote_customer(uuid, text),
  public.lookup_deshazo_blank_quote_customer(uuid, text) from public, anon, authenticated;
grant execute on function private.lookup_deshazo_blank_quote_customer(uuid, text),
  public.lookup_deshazo_blank_quote_customer(uuid, text) to authenticated;

notify pgrst, 'reload schema';
