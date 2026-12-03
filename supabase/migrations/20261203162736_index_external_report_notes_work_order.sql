set local lock_timeout = '1s';
set local statement_timeout = '8s';

create index if not exists deshazo_external_report_notes_work_order_idx
  on public.deshazo_external_report_notes (work_order_id);
