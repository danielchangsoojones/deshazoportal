create or replace function public.claim_deshazo_nightly_sync_alert(p_claim uuid, p_run uuid default null)
returns table (run_id uuid, dyno text, started_at timestamptz, message text)
language sql security invoker set search_path = '' as $$
    with candidate as (
        select alert.run_id
        from public.deshazo_nightly_sync_alerts as alert
        where alert.sent_at is null
          and (alert.claim_expires_at is null or alert.claim_expires_at <= statement_timestamp())
          and (
              (p_run = alert.run_id and alert.finished_at is not null)
              or (p_run is null and alert.finished_at is null and not exists (
                  select 1 from public.deshazo_sync_leases as lease
                  where lease.job_name = 'work_orders'
                    and lease.owner = alert.run_id
                    and lease.expires_at > statement_timestamp()
              ))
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
