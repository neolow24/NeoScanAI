-- Preserve provenance of new saved classroom work; existing documents remain intact.
alter table public.user_documents
  add column if not exists teacher_derived boolean not null default false;

-- Restrictive policy combines with the existing per-owner policy.
create policy teacher_document_role on public.user_documents
  as restrictive for all to authenticated
  using (not teacher_derived or exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.role = 'Преподаватель'
  ))
  with check (not teacher_derived or exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.role = 'Преподаватель'
  ));

-- Once marked, a copy cannot be reclassified by updating its row.
create function public.preserve_teacher_document_origin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.teacher_derived and not new.teacher_derived then
    raise exception 'Teacher document provenance cannot be removed' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.preserve_teacher_document_origin() from public, anon, authenticated;
create trigger preserve_teacher_document_origin
  before update on public.user_documents
  for each row execute function public.preserve_teacher_document_origin();
