-- Column-level INSERT grant required by the existing teacher-only room creation policy.
-- No UPDATE or anonymous privileges; existing RLS and manifest validation remain unchanged.
grant insert (task_files) on public.assignments to authenticated;
notify pgrst, 'reload schema';
