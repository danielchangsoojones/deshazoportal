create function private.list_deshazo_quote_menu_customers(p_query text, p_offset integer)
returns table (customer_number text, customer_name text)
language sql stable security definer set search_path = ''
as $$
  select directory.customer_number, directory.customer_name
  from public.deshazo_customer_directory as directory
  where (select auth.uid()) is not null
    and char_length(btrim(p_query)) <= 200
    and (
      btrim(p_query) = ''
      or strpos(lower(directory.customer_name), lower(btrim(p_query))) > 0
      or strpos(lower(directory.customer_number), lower(btrim(p_query))) > 0
    )
  order by directory.customer_name, directory.customer_number
  limit 51 offset greatest(p_offset, 0);
$$;

create function public.list_deshazo_quote_menu_customers(p_query text, p_offset integer default 0)
returns table (customer_number text, customer_name text)
language sql stable security invoker set search_path = ''
as $$
  select * from private.list_deshazo_quote_menu_customers(p_query, p_offset);
$$;

revoke all on function private.list_deshazo_quote_menu_customers(text, integer),
  public.list_deshazo_quote_menu_customers(text, integer) from public, anon, authenticated;
grant execute on function private.list_deshazo_quote_menu_customers(text, integer),
  public.list_deshazo_quote_menu_customers(text, integer) to authenticated;

notify pgrst, 'reload schema';
