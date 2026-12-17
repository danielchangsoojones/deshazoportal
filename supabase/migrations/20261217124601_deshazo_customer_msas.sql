create function public.can_access_deshazo_msas()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_tags
    where user_id = (select auth.uid()) and tag = 'developer'
  );
$$;

revoke all on function public.can_access_deshazo_msas() from public, anon, authenticated;
grant execute on function public.can_access_deshazo_msas() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deshazo-customer-msas', 'deshazo-customer-msas', false, 10485760, array['application/pdf']);

create policy "Full Application users can read customer MSAs"
on storage.objects for select to authenticated
using (bucket_id = 'deshazo-customer-msas' and (select public.can_access_deshazo_msas()));

create policy "Full Application users can upload customer MSAs"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'deshazo-customer-msas'
  and (select public.can_access_deshazo_msas())
  and cardinality(storage.foldername(name)) = 1
  and (storage.foldername(name))[1] ~ '^customer-[0-9a-f]+$'
  and storage.filename(name) ~ '^[0-9a-f-]{36}_.+\.pdf$'
);

notify pgrst, 'reload schema';
