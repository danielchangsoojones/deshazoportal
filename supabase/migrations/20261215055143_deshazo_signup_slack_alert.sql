create extension if not exists pg_net;
create schema if not exists vault;
create extension if not exists supabase_vault with schema vault;
create schema if not exists private;

create function private.notify_deshazo_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  webhook_url text;
  signup_name text;
begin
  select decrypted_secret into webhook_url
  from vault.decrypted_secrets
  where name = 'deshazo_signup_slack_webhook_url';

  if webhook_url is null or webhook_url !~ '^https://hooks[.]slack[.]com/services/[A-Za-z0-9/_-]+$' then
    return new;
  end if;

  signup_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Name unavailable');
  perform net.http_post(
    url := webhook_url,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object(
      'text', 'New DeShazo portal signup',
      'blocks', jsonb_build_array(jsonb_build_object(
        'type', 'section',
        'text', jsonb_build_object(
          'type', 'plain_text',
          'text', 'New DeShazo portal signup' || chr(10)
            || 'Name: ' || left(signup_name, 200) || chr(10)
            || 'Email: ' || left(new.email, 320)
        )
      ))
    ),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Could not enqueue DeShazo signup alert (SQLSTATE %)', sqlstate;
  return new;
end;
$$;

revoke all on function private.notify_deshazo_signup() from public, anon, authenticated;

create trigger notify_deshazo_signup
after insert on auth.users
for each row
when (new.email is not null)
execute function private.notify_deshazo_signup();
