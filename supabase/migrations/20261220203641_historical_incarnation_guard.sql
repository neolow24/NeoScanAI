-- XR-001: fail closed for ambiguous historical delete conflicts.
-- Never infer cancellation permission from an old fingerprint. Preserve the
-- historical receipt status and cancellation_confirmed. Only block creation
-- using a retired identity; legitimate recovery must choose a new incarnation.
-- All RPC mutations access operations before documents. Drain those transactions
-- and hold both locks through the atomic migration; timeout rather than hang.
set local lock_timeout = '5s';
lock table neoscan_library_private.operations in access exclusive mode;
lock table public.user_documents in share row exclusive mode;
do $migration$
begin
  -- A repeat of this migration must not classify post-cutover conflicts.
  if not exists(select 1 from pg_catalog.pg_attribute
    where attrelid='neoscan_library_private.operations'::regclass
      and attname='historical_create_block' and not attisdropped) then
    alter table neoscan_library_private.operations
      add column historical_create_block boolean not null default false;
    update neoscan_library_private.operations x
      set historical_create_block=true
      where x.kind='delete' and x.status='conflict'
        and not x.cancellation_confirmed and x.incarnation is not null
        and not exists(select 1 from public.user_documents d
          where d.user_id=x.user_id and d.incarnation=x.incarnation);
  end if;
end;
$migration$;
create index if not exists library_conflict_incarnation
  on neoscan_library_private.operations(user_id,incarnation)
  where kind='delete' and status='conflict';

-- Defense in depth: a transaction that entered the previous RPC body before
-- cutover must not insert a guarded incarnation after waiting on the locks.
-- Lock candidate receipt rows (including unmarked ones) so an older
-- repeatable-read snapshot cannot silently skip a concurrently updated guard.
create or replace function neoscan_library_private.guard_historical_create()
returns trigger language plpgsql security invoker set search_path='' as $$
declare blocked boolean;
begin
  for blocked in
    select x.historical_create_block from neoscan_library_private.operations x
    where x.user_id=new.user_id and x.incarnation=new.incarnation
      and x.kind='delete' and x.status='conflict'
    for share
  loop
    if blocked then
      raise exception 'Historical document incarnation blocked; refresh and retry'
        using errcode='40001';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function neoscan_library_private.guard_historical_create() from public,anon,authenticated;
create or replace trigger library_historical_create_guard
before insert on public.user_documents for each row
execute function neoscan_library_private.guard_historical_create();

create or replace function neoscan_library_private.mutate(p_user_id uuid, p_operations jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  teacher boolean := false;
  op jsonb; payload jsonb; op_id uuid; inc uuid; expected bigint; k text; doc_id text;
  fingerprint bytea; receipt neoscan_library_private.operations%rowtype;
  row_data public.user_documents%rowtype;
  has_row boolean; cancelled boolean; status text; results jsonb := '[]'::jsonb;
  final_rev bigint; final_inc uuid; after_id uuid; generation bigint; cutoff bigint; fence_id uuid; fence_scope boolean;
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
  insert into neoscan_library_private.generations(user_id) values(uid) on conflict do nothing;
  select g.generation into generation from neoscan_library_private.generations g where g.user_id=uid;
  for op in select value from pg_catalog.jsonb_array_elements(p_operations) loop
    op_id:=(op->>'operation_id')::uuid; k:=op->>'kind'; doc_id:=op->>'id';
    inc:=(op->>'incarnation')::uuid; expected:=(op->>'expected_revision')::bigint;
    after_id:=(op->>'after_operation_id')::uuid; payload:=op->'payload';
    if op_id is null or k is null or k not in ('create','update','delete','clear','generation','fence') or
       (k in ('create','update','delete') and (doc_id is null or inc is null or char_length(doc_id) not between 1 and 120)) or
       (k in ('update','delete') and (expected is null or expected<1)) then
      raise exception 'Invalid operation' using errcode='22023';
    end if;
    if k='generation' then
      results:=results||jsonb_build_array(jsonb_build_object('operation_id',op_id,'status','generation','generation',generation,'row',null));
      continue;
    end if;
    fingerprint:=pg_catalog.sha256(pg_catalog.convert_to(op::text,'UTF8'));
    select * into receipt from neoscan_library_private.operations x where x.user_id=uid and x.operation_id=op_id;
    if found then
      if receipt.fingerprint<>fingerprint then raise exception 'Operation ID reused with different payload' using errcode='22023'; end if;
      status:=receipt.status;
      cancelled:=receipt.cancellation_confirmed;
      -- Upgrade legacy delete receipts only when the incarnation is no longer live.
      if k='delete' and not cancelled and (teacher or not coalesce((op->>'include_teacher')::boolean,false))
         and not exists(select 1 from public.user_documents d where d.user_id=uid and d.incarnation=inc) then
        insert into neoscan_library_private.tombstones(user_id,incarnation) values(uid,inc) on conflict do nothing;
        update neoscan_library_private.operations x set cancellation_confirmed=true where x.user_id=uid and x.operation_id=op_id;
        cancelled:=true;
      end if;
      row_data:=null;
      if status='ok' then
        select * into row_data from public.user_documents d where d.user_id=uid and d.id=receipt.document_id
          and d.incarnation=receipt.incarnation and d.revision=receipt.revision and (not d.teacher_derived or teacher);
        if not found then status:='conflict'; end if;
      end if;
      results:=results||jsonb_build_array(jsonb_build_object('operation_id',op_id,'status',status,'replayed',true,'cancellation_confirmed',cancelled,'generation',generation,'cutoff',case when k='fence' then receipt.revision else null end,'row',case when status='ok' then to_jsonb(row_data) else null end));
      continue;
    end if;
    status:='conflict'; cancelled:=false; final_rev:=null; final_inc:=inc; row_data:=null;
    if k='fence' then
      cutoff:=generation;
      update neoscan_library_private.generations g set generation=g.generation+1 where g.user_id=uid returning g.generation into generation;
      final_rev:=cutoff;
      status:='fenced';
    elsif k='clear' then
      fence_id:=(op->>'fence_id')::uuid;
      select x.revision, x.include_teacher into cutoff,fence_scope from neoscan_library_private.operations x
        where x.user_id=uid and x.operation_id=fence_id and x.kind='fence' and x.status='fenced';
      if found and fence_scope is not distinct from coalesce((op->>'include_teacher')::boolean,false) then
        -- Only the captured generation is eligible, including rows outside the UI window.
        -- Record every removed incarnation, including pre-protocol rows.
        with removed as (
          delete from public.user_documents d where d.user_id=uid and d.library_generation<=cutoff
            and (not d.teacher_derived or (teacher and fence_scope))
          returning d.incarnation
        ) insert into neoscan_library_private.tombstones(user_id,incarnation)
          select uid,removed.incarnation from removed on conflict do nothing;
        status:='cleared';
      end if;
    else
      select * into row_data from public.user_documents d where d.user_id=uid and d.id=doc_id for update;
      has_row:=found;
      if k='create' then
        if (op->>'generation')::bigint=generation and not has_row and not exists(select 1 from neoscan_library_private.tombstones t where t.user_id=uid and t.incarnation=inc) and not exists(select 1 from neoscan_library_private.operations x where x.user_id=uid and x.incarnation=inc and ((x.kind='create' and x.status='ok') or (x.kind='delete' and x.status='deleted') or x.historical_create_block)) and
           (teacher or not coalesce((payload->>'teacher_derived')::boolean,false)) then
          insert into public.user_documents(id,user_id,incarnation,name,ext,size,time,last_score,content,teacher_derived,library_generation)
          values(doc_id,uid,inc,payload->>'name',payload->>'ext',coalesce(payload->>'size',''),coalesce(payload->>'time',''),(payload->>'last_score')::integer,payload->>'content',coalesce((payload->>'teacher_derived')::boolean,false),generation)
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
        if row_data.incarnation=inc and row_data.revision=expected and (not row_data.teacher_derived or (teacher and coalesce((op->>'include_teacher')::boolean,false))) then
          delete from public.user_documents d where d.user_id=uid and d.id=doc_id and d.incarnation=inc and d.revision=expected;
          if found then status:='deleted'; end if;
        end if;
        -- A different document at the same ID does not make the old
        -- incarnation live. Never tombstone an incarnation still live at any ID.
        if (teacher or not coalesce((op->>'include_teacher')::boolean,false))
           and not exists(select 1 from public.user_documents d where d.user_id=uid and d.incarnation=inc) then
          insert into neoscan_library_private.tombstones(user_id,incarnation) values(uid,inc) on conflict do nothing;
          cancelled:=true;
          if not has_row then status:='deleted'; end if;
        end if;
        final_rev:=expected;
      end if;
    end if;
    insert into neoscan_library_private.operations(user_id,operation_id,fingerprint,kind,document_id,incarnation,revision,status,include_teacher,cancellation_confirmed)
      values(uid,op_id,fingerprint,k,doc_id,final_inc,final_rev,status,case when k='fence' then coalesce((op->>'include_teacher')::boolean,false) else null end,cancelled);
    results:=results||jsonb_build_array(jsonb_build_object('operation_id',op_id,'status',status,'replayed',false,'cancellation_confirmed',cancelled,'generation',generation,'cutoff',case when k='fence' then final_rev else null end,'row',case when status='ok' then to_jsonb(row_data) else null end));
  end loop;
  return results;
end;
$$;
