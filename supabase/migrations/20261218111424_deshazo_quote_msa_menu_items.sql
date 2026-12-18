-- Dedicated settings items survive the quote editor's legacy bulk sync.
alter table public.editable_inspection_menu_items
  add column managed_in_settings boolean not null default false;

create table public.deshazo_quote_msa_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  customer_number text not null references public.deshazo_customer_directory (customer_number),
  label text not null check (btrim(label) <> ''),
  description text not null check (btrim(description) <> ''),
  internal_cost numeric(12, 2) not null check (internal_cost >= 0),
  customer_price numeric(12, 2) not null check (customer_price >= 0),
  created_at timestamptz not null default now()
);

create index deshazo_quote_msa_items_customer_idx
  on public.deshazo_quote_msa_items (customer_number, created_at desc, id);

alter table public.deshazo_quote_msa_items enable row level security;
revoke all on public.deshazo_quote_msa_items from public, anon, authenticated;
grant select, insert, update, delete on public.deshazo_quote_msa_items to authenticated;

-- Match the shared quote menu's read access and owner-scoped writes.
create policy "Signed-in quote users can read MSA items"
  on public.deshazo_quote_msa_items for select to authenticated using (true);
create policy "Users can add their own MSA items"
  on public.deshazo_quote_msa_items for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Users can edit their own MSA items"
  on public.deshazo_quote_msa_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Users can delete their own MSA items"
  on public.deshazo_quote_msa_items for delete to authenticated
  using (user_id = (select auth.uid()));

create function private.find_deshazo_quote_menu_customers(p_query text, p_exact boolean)
returns table (customer_number text, customer_name text)
language sql stable security definer set search_path = ''
as $$
  select directory.customer_number, directory.customer_name
  from public.deshazo_customer_directory as directory
  where (select auth.uid()) is not null
    and char_length(btrim(p_query)) between 1 and 200
    and case when p_exact then
      lower(btrim(directory.customer_name)) = lower(btrim(p_query))
    else
      strpos(lower(directory.customer_name), lower(btrim(p_query))) > 0
      or strpos(lower(directory.customer_number), lower(btrim(p_query))) > 0
    end
  order by directory.customer_name, directory.customer_number
  limit 25;
$$;

create function public.find_deshazo_quote_menu_customers(p_query text, p_exact boolean default false)
returns table (customer_number text, customer_name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.find_deshazo_quote_menu_customers(p_query, p_exact); $$;

revoke all on function private.find_deshazo_quote_menu_customers(text, boolean),
  public.find_deshazo_quote_menu_customers(text, boolean) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.find_deshazo_quote_menu_customers(text, boolean),
  public.find_deshazo_quote_menu_customers(text, boolean) to authenticated;

-- Retire PDF uploads while preserving any existing objects and read access.
drop policy if exists "Full Application users can upload customer MSAs" on storage.objects;

notify pgrst, 'reload schema';
