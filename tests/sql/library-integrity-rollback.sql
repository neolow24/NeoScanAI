-- Run on a staging instance first. Synthetic accounts and rows; always rolls back.
BEGIN;
DO $setup$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
BEGIN
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(a,a::text||'@example.invalid','{"full_name":"Synthetic QA"}'),(b,b::text||'@example.invalid','{"full_name":"Synthetic QA"}');
UPDATE public.user_profiles SET role='Преподаватель' WHERE user_id=b;
UPDATE public.user_profiles SET role='Студент' WHERE user_id=a;
perform set_config('qa.a',a::text,true); perform set_config('qa.b',b::text,true);
END $setup$;
SET LOCAL ROLE authenticated;
DO $qa$
DECLARE a uuid:=current_setting('qa.a')::uuid; b uuid:=current_setting('qa.b')::uuid;
i uuid:=gen_random_uuid(); j uuid:=gen_random_uuid(); tomb uuid:=gen_random_uuid();
c jsonb; u jsonb; d jsonb; r jsonb; first_r jsonb; clr jsonb; fence jsonb;
BEGIN
perform set_config('request.jwt.claim.sub',a::text,true);
c:=jsonb_build_object('kind','create','generation',1,'operation_id',gen_random_uuid(),'id','qa','incarnation',i,'payload',jsonb_build_object('name','qa.txt','ext','txt','content','original','teacher_derived',false));
first_r:=public.library_mutate_v1(a,jsonb_build_array(c)); if first_r#>>'{0,status}' is distinct from 'ok' or first_r#>>'{0,row,revision}' is distinct from '1' then raise exception 'create'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(c)); if r#>'{0,row}' is distinct from first_r#>'{0,row}' or r#>>'{0,replayed}' is distinct from 'true' then raise exception 'replay mismatch'; end if;
begin perform public.library_mutate_v1(a,jsonb_build_array(c||jsonb_build_object('payload',jsonb_build_object('content','changed')))); raise exception 'different payload reused op'; exception when invalid_parameter_value then null; end;
u:=jsonb_build_object('kind','update','operation_id',gen_random_uuid(),'id','qa','incarnation',i,'expected_revision',1,'payload',jsonb_build_object('name','qa.txt','ext','txt','content','updated'));
r:=public.library_mutate_v1(a,jsonb_build_array(u)); if r#>>'{0,row,revision}' is distinct from '2' then raise exception 'update'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(u||jsonb_build_object('operation_id',gen_random_uuid()))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'stale update'; end if;
d:=jsonb_build_object('kind','delete','operation_id',gen_random_uuid(),'id','qa','incarnation',i,'expected_revision',1,'after_operation_id',u->>'operation_id'); r:=public.library_mutate_v1(a,jsonb_build_array(d)); if r#>>'{0,status}' is distinct from 'deleted' then raise exception 'delete with unknown update receipt'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(c)); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'resurrection'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(c||jsonb_build_object('operation_id',gen_random_uuid(),'incarnation',j))); if r#>>'{0,status}' is distinct from 'ok' then raise exception 'replacement'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(d||jsonb_build_object('operation_id',gen_random_uuid()))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'stale delete'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(jsonb_build_object('kind','delete','operation_id',gen_random_uuid(),'id','late','incarnation',tomb,'expected_revision',1))); if r#>>'{0,status}' is distinct from 'deleted' then raise exception 'absent delete'; end if;
r:=public.library_mutate_v1(a,jsonb_build_array(c||jsonb_build_object('operation_id',gen_random_uuid(),'id','late','incarnation',tomb))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'late create after tombstone'; end if;
begin perform public.library_mutate_v1(b,jsonb_build_array(c)); raise exception 'cross-account succeeded'; exception when insufficient_privilege then null; end;
begin delete from public.user_documents where user_id=a; raise exception 'legacy write succeeded'; exception when insufficient_privilege then null; end;
begin perform 1 from neoscan_library_private.operations; raise exception 'receipt read succeeded'; exception when insufficient_privilege then null; end;
r:=public.library_mutate_v1(a,jsonb_build_array(c||jsonb_build_object('operation_id',gen_random_uuid(),'incarnation',gen_random_uuid(),'id','protected','payload',jsonb_build_object('name','qa.txt','ext','txt','content','teacher','teacher_derived',true)))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'student created protected row'; end if;
perform set_config('request.jwt.claim.sub',b::text,true);
if exists(select 1 from public.user_documents where user_id=a) then raise exception 'RLS cross-account read'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(c||jsonb_build_object('operation_id',gen_random_uuid(),'incarnation',gen_random_uuid(),'id','protected','payload',jsonb_build_object('name','qa.txt','ext','txt','content','teacher','teacher_derived',true)))); if r#>>'{0,status}' is distinct from 'ok' then raise exception 'teacher create'; end if;
fence:=jsonb_build_object('kind','fence','operation_id',gen_random_uuid(),'include_teacher',false);
r:=public.library_mutate_v1(b,jsonb_build_array(fence)); if r#>>'{0,status}' is distinct from 'fenced' then raise exception 'fence'; end if;
clr:=jsonb_build_object('kind','clear','operation_id',gen_random_uuid(),'include_teacher',false,'fence_id',fence->>'operation_id');
r:=public.library_mutate_v1(b,jsonb_build_array(clr)); if r#>>'{0,status}' is distinct from 'cleared' or not exists(select 1 from public.user_documents where user_id=b and id='protected') then raise exception 'personal clear removed protected'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(c||jsonb_build_object('operation_id',gen_random_uuid(),'incarnation',gen_random_uuid(),'id','new','generation',2))); if r#>>'{0,status}' is distinct from 'ok' then raise exception 'new'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(clr)); if r#>>'{0,replayed}' is distinct from 'true' or not exists(select 1 from public.user_documents where user_id=b and id='new') then raise exception 'clear replay deleted newer row'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(fence)); if r#>>'{0,cutoff}' is distinct from '1' or r#>>'{0,generation}' is distinct from '2' then raise exception 'fence replay changed cutoff'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(c||jsonb_build_object('operation_id',gen_random_uuid(),'incarnation',gen_random_uuid(),'id','late-before-fence'))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'old generation accepted'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(clr||jsonb_build_object('operation_id',gen_random_uuid()))); if r#>>'{0,status}' is distinct from 'cleared' or not exists(select 1 from public.user_documents where user_id=b and id='new') then raise exception 'cutoff not stable'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(clr||jsonb_build_object('operation_id',gen_random_uuid(),'include_teacher',true))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'fence scope changed'; end if;
r:=public.library_mutate_v1(b,jsonb_build_array(clr||jsonb_build_object('operation_id',gen_random_uuid(),'fence_id',gen_random_uuid()))); if r#>>'{0,status}' is distinct from 'conflict' then raise exception 'unconfirmed fence accepted'; end if;
begin perform 1 from neoscan_library_private.generations; raise exception 'generation table read succeeded'; exception when insufficient_privilege then null; end;
begin perform 1 from neoscan_library_private.tombstones; raise exception 'tombstone table read succeeded'; exception when insufficient_privilege then null; end;
END $qa$;
RESET ROLE;
DO $grants$ BEGIN
if has_function_privilege('anon','public.library_mutate_v1(uuid,jsonb)','EXECUTE') then raise exception 'anon grant'; end if;
END $grants$;
select 'PASS authenticated CAS, receipts, tombstone, RLS and role checks' as result;
ROLLBACK;

