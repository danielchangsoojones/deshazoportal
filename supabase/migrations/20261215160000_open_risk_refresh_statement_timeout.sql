-- The platform sets statement_timeout = 2min for every connection
-- (/etc/postgresql-custom/platform-defaults.conf), and pg_cron runs jobs over
-- ordinary libpq connections, so the jobs from 20261215150000 inherit it.
-- A full rebuild (about 2,900 customers in one transaction) needs longer: the
-- first run was cancelled at 2 minutes and rolled back.
--
-- Raise the limit for the job's own connection only. In a multi-statement
-- command Postgres starts a fresh statement timer for each statement, so the
-- refresh runs under the new value. Overlapping runs are already prevented by
-- the advisory lock inside refresh_asset_summaries (a second run returns
-- "skipped"), so a long full rebuild cannot stack up behind itself.
--
-- To run a rebuild by hand, use the same form:
--   set statement_timeout = '30min';
--   select open_risk_private.refresh_asset_summaries(true);

-- cron.schedule with an existing job name updates that job in place.
select cron.schedule(
  'refresh-deshazo-open-risk-summaries',
  '4,14,24,34,44,54 * * * *',
  $$set statement_timeout = '30min'; select open_risk_private.refresh_asset_summaries()$$
);

select cron.schedule(
  'full-refresh-deshazo-open-risk-summaries',
  '15 11 * * *',
  $$set statement_timeout = '30min'; select open_risk_private.refresh_asset_summaries(true)$$
);
