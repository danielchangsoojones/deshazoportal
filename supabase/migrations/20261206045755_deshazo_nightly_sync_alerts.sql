create table public.deshazo_nightly_sync_alerts (
    run_id uuid primary key,
    dyno text,
    started_at timestamptz not null,
    finished_at timestamptz,
    message text,
    claim_id uuid,
    claim_expires_at timestamptz,
    sent_at timestamptz
);

alter table public.deshazo_nightly_sync_alerts enable row level security;
revoke all on public.deshazo_nightly_sync_alerts from public, anon, authenticated;
grant select, insert, update on public.deshazo_nightly_sync_alerts to service_role;

create index deshazo_nightly_sync_alerts_pending
    on public.deshazo_nightly_sync_alerts (started_at) where sent_at is null;

create function public.claim_deshazo_nightly_sync_alert(p_claim uuid, p_run uuid default null)
returns table (run_id uuid, dyno text, started_at timestamptz, message text)
language sql security invoker set search_path = '' as $$
    with candidate as (
        select alert.run_id
        from public.deshazo_nightly_sync_alerts as alert
        where (p_run is null or alert.run_id = p_run)
          and alert.sent_at is null
          and (alert.claim_expires_at is null or alert.claim_expires_at <= statement_timestamp())
          and (
              alert.finished_at is not null or not exists (
                  select 1 from public.deshazo_sync_leases as lease
                  where lease.job_name = 'work_orders'
                    and lease.owner = alert.run_id
                    and lease.expires_at > statement_timestamp()
              )
          )
        order by alert.started_at
        limit 1
        for update of alert skip locked
    )
    update public.deshazo_nightly_sync_alerts as alert
    set claim_id = p_claim, claim_expires_at = statement_timestamp() + interval '5 minutes'
    from candidate
    where alert.run_id = candidate.run_id
    returning alert.run_id, alert.dyno, alert.started_at, alert.message;
$$;

revoke all on function public.claim_deshazo_nightly_sync_alert(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_deshazo_nightly_sync_alert(uuid, uuid) to service_role;
