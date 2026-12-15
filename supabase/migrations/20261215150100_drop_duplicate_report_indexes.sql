-- Exact duplicates of other indexes on the same columns. Each one costs write
-- time on every nightly sync and splits index usage with its twin.
--
-- deshazo_external_report_cranes_work_order_idx (work_order_id, crane_index)
--   duplicates the unique constraint index
--   deshazo_external_report_cranes_work_order_id_crane_index_key (3 scans vs 752k).
-- deshazo_external_report_sections_inspection_row_idx (inspection_row_id)
--   duplicates deshazo_external_report_sections_inspection_idx (22k scans vs 3.5M);
--   queries that used it fall back to the twin with the same plan.
--
-- Indexes that are unused but not duplicates (for example
-- deshazo_external_report_points_condition_idx, 119 MB, 0 scans) are left for a
-- separate review: usage statistics alone do not show whether a rare report needs them.

drop index if exists public.deshazo_external_report_cranes_work_order_idx;
drop index if exists public.deshazo_external_report_sections_inspection_row_idx;
