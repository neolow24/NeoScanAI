-- NeoScanAI assignment attachments. Additive; legacy image bucket and column remain unchanged.
alter table public.assignments add column task_files jsonb not null default '[]'::jsonb;
alter table public.assignments add constraint assignment_task_files_count
  check (jsonb_typeof(task_files) = 'array' and jsonb_array_length(task_files) <= 5);
create index assignments_task_files_gin on public.assignments using gin(task_files jsonb_path_ops);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('assignment-files','assignment-files',false,10485760,array[
 'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 'text/plain','image/jpeg','image/png','image/webp'
]);

create schema if not exists neoscan_private;
revoke all on schema neoscan_private from public;
grant usage on schema neoscan_private to authenticated;

create function neoscan_private.can_read_assignment_file(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and exists (
   select 1 from public.assignments a
   where a.task_files @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('path',p_path))
     and (a.teacher_id=auth.uid() or (a.is_open and a.archived_at is null and exists(
       select 1 from public.room_members m where m.assignment_id=a.id and m.student_id=auth.uid()
     )))
 );
$$;
revoke all on function neoscan_private.can_read_assignment_file(text) from public, anon, authenticated;
grant execute on function neoscan_private.can_read_assignment_file(text) to authenticated;

-- Only the new bucket is affected. Teachers can upload original files into their own UUID folder.
create policy assignment_files_upload on storage.objects for insert to authenticated
with check (
 bucket_id='assignment-files' and (storage.foldername(name))[1]=(select auth.uid())::text
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|docx|xlsx|pptx|txt|jpg|jpeg|png|webp)$'
 and exists(select 1 from public.user_profiles p where p.user_id=(select auth.uid()) and p.role='Преподаватель')
);
create policy assignment_files_read on storage.objects for select to authenticated
using (bucket_id='assignment-files' and (
 (storage.foldername(name))[1]=(select auth.uid())::text
 or neoscan_private.can_read_assignment_file(name)
));
create policy assignment_files_remove_unattached on storage.objects for delete to authenticated
using (bucket_id='assignment-files' and (storage.foldername(name))[1]=(select auth.uid())::text
 and not exists (select 1 from public.assignments a
   where a.teacher_id=(select auth.uid()) and a.task_files @> jsonb_build_array(jsonb_build_object('path',objects.name))));

-- Validate the complete manifest atomically when the assignment is created. Published files are immutable.
create function neoscan_private.validate_assignment_files()
returns trigger language plpgsql security definer set search_path = '' as $$
declare f jsonb; p text; n text; ext text; expected text; object_meta jsonb;
begin
 if tg_op='UPDATE' then
   if new.task_files is distinct from old.task_files then raise exception 'Нельзя изменять опубликованные вложения'; end if;
   return new;
 end if;
 if jsonb_typeof(new.task_files) is distinct from 'array' or jsonb_array_length(new.task_files)>5 then
   raise exception 'Не более пяти вложений';
 end if;
 if jsonb_array_length(new.task_files)=0 then return new; end if;
 if auth.uid() is null or new.teacher_id is distinct from auth.uid()
   or not exists(select 1 from public.user_profiles p where p.user_id=auth.uid() and p.role='Преподаватель') then
   raise exception 'Загрузка доступна преподавателю';
 end if;
 if (select count(distinct x->>'path') from jsonb_array_elements(new.task_files) x) <> jsonb_array_length(new.task_files) then
   raise exception 'Повторяющееся вложение';
 end if;
 for f in select value from jsonb_array_elements(new.task_files) loop
   if jsonb_typeof(f) is distinct from 'object' or jsonb_typeof(f->'name') is distinct from 'string'
      or jsonb_typeof(f->'path') is distinct from 'string' or jsonb_typeof(f->'size') is distinct from 'number'
      or jsonb_typeof(f->'mime') is distinct from 'string' then raise exception 'Неверные данные файла'; end if;
   p:=f->>'path'; n:=f->>'name'; ext:=lower(split_part(p,'.',2));
   if p !~ ('^'||new.teacher_id::text||'/[0-9a-f-]{36}\.(pdf|docx|xlsx|pptx|txt|jpg|jpeg|png|webp)$')
      or char_length(n) not between 1 and 180 or n ~ '[[:cntrl:]/\\]' then raise exception 'Недопустимый путь или имя файла'; end if;
   expected:=case ext when 'pdf' then 'application/pdf'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    when 'txt' then 'text/plain' when 'jpg' then 'image/jpeg' when 'jpeg' then 'image/jpeg'
    when 'png' then 'image/png' when 'webp' then 'image/webp' end;
   if f->>'mime' is distinct from expected or lower(regexp_replace(n,'^.*\.','')) is distinct from ext
      or (f->>'size')::numeric not between 1 and 10485760 or trunc((f->>'size')::numeric)<>(f->>'size')::numeric then
      raise exception 'Недопустимый формат или размер';
   end if;
   select o.metadata into object_meta from storage.objects o where o.bucket_id='assignment-files' and o.name=p;
   if not found or (object_meta->>'size')::numeric is distinct from (f->>'size')::numeric
       or object_meta->>'mimetype' is distinct from expected then
      raise exception 'Файл не загружен или метаданные не совпадают';
   end if;
 end loop;
 return new;
end;
$$;
revoke all on function neoscan_private.validate_assignment_files() from public, anon, authenticated;
create trigger validate_assignment_files before insert or update of task_files on public.assignments
for each row execute function neoscan_private.validate_assignment_files();

-- Existing room code rate limits, authorization, membership creation and response fields are preserved.
CREATE OR REPLACE FUNCTION public.get_room_by_code(p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
declare actor uuid := auth.uid(); room public.assignments; hits int;
begin
  if actor is null then raise exception 'Требуется вход'; end if;
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{10}$' then return null; end if;
  insert into public.room_lookup_limits as limits values (actor,clock_timestamp(),1)
  on conflict (user_id) do update set
    attempts = case when limits.window_started < clock_timestamp()-interval '1 minute' then 1 else least(limits.attempts+1,13) end,
    window_started = case when limits.window_started < clock_timestamp()-interval '1 minute' then clock_timestamp() else limits.window_started end
  returning attempts into hits;
  if hits > 12 then return jsonb_build_object('error','Слишком много попыток. Подождите минуту.'); end if;
  select * into room from public.assignments a where a.room_code=p_code and a.is_open and a.archived_at is null;
  if not found then return null; end if;
  insert into public.room_members values (room.id,actor) on conflict do nothing;
  return jsonb_build_object('id',room.id,'title',room.title,'room_code',room.room_code,
    'time_limit_minutes',room.time_limit_minutes,'task_description',room.task_description,'task_image_path',room.task_image_path,'strict_exam',room.strict_exam,'task_files',room.task_files);
end;
$function$;
notify pgrst,'reload schema';
