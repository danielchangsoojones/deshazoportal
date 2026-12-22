alter table public.user_profiles
  add column job_title text,
  add constraint user_profiles_job_title_length
    check (char_length(job_title) <= 120);

notify pgrst, 'reload schema';
