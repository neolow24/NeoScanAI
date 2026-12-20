-- Existing records receive a stable incarnation and revision without changing their contents.
alter table public.user_documents
  add column incarnation uuid not null default gen_random_uuid(),
  add column revision bigint not null default 1 check (revision > 0);
create unique index user_documents_incarnation_unique on public.user_documents(user_id, incarnation);
create schema neoscan_library_private;
revoke all on schema neoscan_library_private from public, anon, authenticated;
grant usage on schema neoscan_library_private to authenticated;
-- Durable, content-free receipts: retries remain safe even after a record is deleted.
create table neoscan_library_private.operations (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  fingerprint bytea not null,
  kind text not null,
  document_id text,
  incarnation uuid,
  revision bigint,
  status text not null,
  primary key(user_id, operation_id)
);
alter table neoscan_library_private.operations enable row level security;
revoke all on table neoscan_library_private.operations from public, anon, authenticated;
create unique index library_created_incarnation on neoscan_library_private.operations(user_id, incarnation)
  where kind='create' and status='ok';
create index library_deleted_incarnation on neoscan_library_private.operations(user_id, incarnation) where kind='delete' and status='deleted';

-- Not exposed as an API schema. The only public RPC is an invoker wrapper.
create function neoscan_library_private.mutate(p_user_id uuid, p_operations jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  teacher boolean := false;
  op jsonb; payload jsonb; op_id uuid; inc uuid; expected bigint; k text; doc_id text;
  fingerprint bytea; receipt neoscan_library_private.operations%rowtype;
  row_data public.user_documents%rowtype;
  has_row boolean; status text; results jsonb := '[]'::jsonb;
  final_rev bigint; final_inc uuid; after_id uuid;
begin
  if uid is null or p_user_id is distinct from uid then
    raise exception 'Account mismatch' using errcode='42501';
  end if;
  if jsonb_typeof(p_operations) is distinct from 'array' or jsonb_array_length(p_operations) not between 1 and 25 then
    raise exception 'Invalid operations batch' using errcode='22023';
  end if;
  -- Serialize all document operations per account, including clear. CAS still checks
  -- an explicitly observed revision, never "the latest" merely because the lock was acquired.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('neoscan-library:'||uid::text,0));
  select p.role='Преподаватель' into teacher from public.user_profiles p where p.user_id=uid for share;
  teacher:=coalesce(teacher,false);
  for op in select value from pg_catalog.jsonb_array_elements(p_operations) loop
    op_id:=(op->>'operation_id')::uuid; k:=op->>'kind'; doc_id:=op->>'id';
    inc:=(op->>'incarnation')::uuid; expected:=(op->>'expected_revision')::bigint;
    after_id:=(op->>'after_operation_id')::uuid; payload:=op->'payload';
    if op_id is null or k is null or k not in ('create','update','delete','clear') or
       (k<>'clear' and (doc_id is null or inc is null or char_length(doc_id) not between 1 and 120)) or
       (k in ('update','delete') and (expected is null or expected<1)) then
      raise exception 'Invalid operation' using errcode='22023';
    end if;
    fingerprint:=pg_catalog.sha256(pg_catalog.convert_to(op::text,'UTF8'));
    select * into receipt from neoscan_library_private.operations x where x.user_id=uid and x.operation_id=op_id;
    if found then
      if receipt.fingerprint<>fingerprint then raise exception 'Operation ID reused with different payload' using errcode='22023'; end if;
      status:=receipt.status;
      row_data:=null;
      if status='ok' then
        select * into row_data from public.user_documents d where d.user_id=uid and d.id=receipt.document_id
          and d.incarnation=receipt.incarnation and d.revision=receipt.revision and (not d.teacher_derived or teacher);
        if not found then status:='conflict'; end if;
      end if;
      results:=results||jsonb_build_array(jsonb_build_object('operation_id',op_id,'status',status,'replayed',true,'row',case when status='ok' then to_jsonb(row_data) else null end));
      continue;
    end if;
    status:='conflict'; final_rev:=null; final_inc:=inc; row_data:=null;
    if k='clear' then
      delete from public.user_documents d where d.user_id=uid and (not d.teacher_derived or (teacher and coalesce((op->>'include_teacher')::boolean,false)));
      status:='cleared';
    else
      select * into row_data from public.user_documents d where d.user_id=uid and d.id=doc_id for update;
      has_row:=found;
      if k='create' then
        if not has_row and not exists(select 1 from neoscan_library_private.operations x where x.user_id=uid and x.incarnation=inc and ((x.kind='create' and x.status='ok') or (x.kind='delete' and x.status='deleted'))) and
           (teacher or not coalesce((payload->>'teacher_derived')::boolean,false)) then
          insert into public.user_documents(id,user_id,incarnation,name,ext,size,time,last_score,content,teacher_derived)
          values(doc_id,uid,inc,payload->>'name',payload->>'ext',coalesce(payload->>'size',''),coalesce(payload->>'time',''),(payload->>'last_score')::integer,payload->>'content',coalesce((payload->>'teacher_derived')::boolean,false))
          returning * into row_data;
          status:='ok'; final_rev:=row_data.revision;
        end if;
      elsif k='update' then
        if has_row and row_data.incarnation=inc and row_data.revision=expected and
           (teacher or not row_data.teacher_derived) and (teacher or not coalesce((payload->>'teacher_derived')::boolean,false)) then
          update public.user_documents d set name=payload->>'name',ext=payload->>'ext',size=coalesce(payload->>'size',''),time=coalesce(payload->>'time',''),last_score=(payload->>'last_score')::integer,
            content=payload->>'content',teacher_derived=d.teacher_derived or coalesce((payload->>'teacher_derived')::boolean,false),revision=d.revision+1
          where d.user_id=uid and d.id=doc_id and d.incarnation=inc and d.revision=expected returning * into row_data;
          if found then status:='ok'; final_rev:=row_data.revision; end if;
        end if;
      elsif k='delete' then
        -- If the last save had an unknown response, its receipt identifies the
        -- exact revision to delete. Never target a later unrelated revision.
        if after_id is not null then
          select x.revision into final_rev from neoscan_library_private.operations x
            where x.user_id=uid and x.operation_id=after_id and x.document_id=doc_id and x.incarnation=inc and x.kind in ('create','update') and x.status='ok';
          if found then expected:=final_rev; end if;
        end if;
        if not has_row then status:='deleted';
        elsif row_data.incarnation=inc and row_data.revision=expected and (not row_data.teacher_derived or (teacher and coalesce((op->>'include_teacher')::boolean,false))) then
          delete from public.user_documents d where d.user_id=uid and d.id=doc_id and d.incarnation=inc and d.revision=expected;
          if found then status:='deleted'; end if;
        end if;
        final_rev:=expected;
      end if;
    end if;
    insert into neoscan_library_private.operations(user_id,operation_id,fingerprint,kind,document_id,incarnation,revision,status)
      values(uid,op_id,fingerprint,k,doc_id,final_inc,final_rev,status);
    results:=results||jsonb_build_array(jsonb_build_object('operation_id',op_id,'status',status,'replayed',false,'row',case when status='ok' then to_jsonb(row_data) else null end));
  end loop;
  return results;
end;
$$;
revoke all on function neoscan_library_private.mutate(uuid,jsonb) from public, anon, authenticated;
grant execute on function neoscan_library_private.mutate(uuid,jsonb) to authenticated;
create function public.library_mutate_v1(p_user_id uuid,p_operations jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select neoscan_library_private.mutate(p_user_id,p_operations);
$$;
revoke all on function public.library_mutate_v1(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.library_mutate_v1(uuid,jsonb) to authenticated;
-- No legacy blind writes from browser clients. SELECT remains governed by the existing RLS.
revoke insert, update, delete, truncate on public.user_documents from public, anon, authenticated;
