import os, psycopg, pathlib, uuid, json, threading, time, sys
from psycopg.types.json import Jsonb
ROOT=pathlib.Path(__file__).resolve().parents[2]
DSN='host=127.0.0.1 port=55440 dbname=postgres user=postgres connect_timeout=3'
def conn():return psycopg.connect(DSN,autocommit=True)
admin=conn()
assert admin.execute("select to_regclass('public.user_documents') is null and to_regnamespace('auth') is null").fetchone()[0], 'disposable empty database required'
admin.execute((ROOT/'tests/integration/review-afa-local-schema.sql').read_text())
for version in ('20261220124804','20261220195454'):
 admin.execute(next((ROOT/'supabase/migrations').glob(version+'*.sql')).read_text())
def uid():return str(uuid.uuid4())
def user(role='Студент'):
 a=uid();admin.execute('insert into auth.users(id) values(%s)',(a,));admin.execute('update user_profiles set role=%s where user_id=%s',(role,a));return a
def auth(a):
 c=conn();c.execute('set role authenticated');c.execute("select set_config('request.jwt.claim.sub',%s,false)",(a,));return c
def new(role='Студент'):a=user(role);return a,auth(a)
def rpc(c,a,*ops):return c.execute('select public.library_mutate_v1(%s,%s)',(a,Jsonb(ops))).fetchone()[0]
def st(c,a,o,status):
 r=rpc(c,a,o)[0];assert r['status']==status,r;return r
def create(id='doc',inc=None,gen=1,teacher=False):
 o=dict(kind='create',operation_id=uid(),id=id,incarnation=inc or uid(),payload=dict(name='qa.txt',ext='txt',content='synthetic',teacher_derived=teacher))
 if gen is not None:o['generation']=gen
 return o
def delete(o,rev=1,**extra):return dict(kind='delete',operation_id=uid(),id=o['id'],incarnation=o['incarnation'],expected_revision=rev,**extra)
def update(o,rev=1,**extra):return dict(o,kind='update',operation_id=uid(),expected_revision=rev,**extra)
def count(c):return c.execute('select count(*) from user_documents').fetchone()[0]
def tomb(a,i):return admin.execute('select exists(select 1 from neoscan_library_private.tombstones where user_id=%s and incarnation=%s)',(a,i)).fetchone()[0]
def denied(fn,code='42501'):
 try:fn()
 except psycopg.Error as e:assert e.sqlstate==code,e;return
 raise AssertionError('expected error')
# Seed actual v1 pre-generation receipt, then actual generation-era conflict receipts BEFORE migration.
v1,c1=new();legacy=create('old-v1',gen=None);st(c1,v1,legacy,'ok')
admin.execute(next((ROOT/'supabase/migrations').glob('20261220200925*.sql')).read_text())
def legacy_conflict():
 a,c=new();old=create();other=create();st(c,a,other,'ok');q=delete(old);st(c,a,q,'conflict');st(c,a,delete(other),'deleted');return a,c,old,q
a0,c0,old0,q0=legacy_conflict()
a1,c2,old1,q1=legacy_conflict()
# Genuine old conflict against live newer revision: should not be tombstoned by migration.
a2,c3=new();live=create();st(c3,a2,live,'ok');st(c3,a2,update(live),'ok');q2=delete(live);st(c3,a2,q2,'conflict')
a3,c4,old3,q3=legacy_conflict()
a4,c5,old4,q4=legacy_conflict()
a5,c6=new('Преподаватель');protected=create('protected',teacher=True)
st(c6,a5,protected,'ok')
admin.execute("update user_profiles set role='Студент' where user_id=%s",(a5,))
protected_q=delete(protected,include_teacher=True);st(c6,a5,protected_q,'conflict')
admin.execute(next((ROOT/'supabase/migrations').glob('20261220202235*.sql')).read_text())
xr_sql=pathlib.Path(os.environ['XR_MIGRATION_PATH']).read_text() if 'XR_MIGRATION_PATH' in os.environ else next((ROOT/'supabase/migrations').glob('*_historical_incarnation_guard.sql')).read_text()
# A request entering the previous RPC while migration holds its locks must
# either conflict or roll back; it may never insert the historical identity.
admin.execute('begin')
admin.execute(xr_sql)
cutover=[]
def during_cutover():
 try: cutover.append(rpc(c5,a4,old4)[0])
 except psycopg.Error as e: cutover.append({'sqlstate':e.sqlstate})
worker=threading.Thread(target=during_cutover,daemon=True)
worker.start();time.sleep(.15);cutover_waited=worker.is_alive()
admin.execute('commit');worker.join(5)
print('POSTGRESQL',admin.execute('select version()').fetchone()[0],flush=True)
tests=[]
def test(fn):tests.append(fn);return fn
@test
def migration_blocks_late_create_without_replay_of_old_conflict():
 # User already discarded old draft on 34eb410, no retry of delete is expected.
 assert count(c0)==0
 result=st(c0,a0,old0,'conflict')
 assert count(c0)==0
@test
def genuine_old_conflict_receipt_is_safely_upgraded_on_exact_replay():
 r=st(c2,a1,q1,'conflict');assert r['replayed'] and r['cancellation_confirmed'] and tomb(a1,old1['incarnation'])
 st(c2,a1,old1,'conflict')
@test
def genuine_old_conflict_against_live_newer_revision_not_cancelled():
 r=st(c3,a2,q2,'conflict');assert not r['cancellation_confirmed'];assert not tomb(a2,live['incarnation']);assert count(c3)==1
 st(c3,a2,update(live,rev=2),'ok')
@test
def old_v1_confirmed_create_receipt_replays_without_generation():
 r=st(c1,v1,legacy,'ok');assert r['replayed'] and r['row']['library_generation']==1
@test
def old_v1_new_create_missing_generation_fails_closed():
 a,c=new();o=create(gen=None);st(c,a,o,'conflict');assert count(c)==0
@test
def old_v1_clear_without_fence_fails_closed_and_old_update_still_cas():
 a,c=new();o=create();st(c,a,o,'ok');st(c,a,dict(kind='clear',operation_id=uid(),include_teacher=False),'conflict');assert count(c)==1
 u=update(o);u.pop('generation',None);st(c,a,u,'ok');st(c,a,dict(u,operation_id=uid()),'conflict')
@test
def cancelled_incarnation_never_reused_with_new_id_generation_or_operation():
 a,c=new();o=create();q=delete(o);assert st(c,a,q,'deleted')['cancellation_confirmed']
 f=dict(kind='fence',operation_id=uid(),include_teacher=False);st(c,a,f,'fenced')
 st(c,a,create('different',o['incarnation'],gen=2),'conflict')
 st(c,a,o,'conflict');assert count(c)==0
@test
def cancelled_delete_replay_preserves_later_replacement():
 a,c=new();o=create();st(c,a,o,'ok');q=delete(o);assert st(c,a,q,'deleted')['cancellation_confirmed']
 replacement=create();st(c,a,replacement,'ok');r=st(c,a,q,'deleted');assert r['replayed'] and r['cancellation_confirmed'];assert count(c)==1
@test
def cancellation_conflict_mismatched_payload_rejected():
 a,c=new();o=create();q=delete(o);st(c,a,q,'deleted');denied(lambda:rpc(c,a,dict(q,id='different')),'22023')
@test
def cancellation_and_bad_batch_are_rolled_back_together():
 a,c=new();o=create();bad=create('bad');bad['payload']['content']='x'*1000001
 denied(lambda:rpc(c,a,delete(o),bad),'23514');assert not tomb(a,o['incarnation']);st(c,a,o,'ok')
@test
def delayed_cancel_after_concurrent_create_does_not_leave_row():
 a,c=new();d=auth(a);o=create();c.execute('begin');st(c,a,o,'ok');out=[]
 t=threading.Thread(target=lambda:out.append(rpc(d,a,delete(o,after_operation_id=o['operation_id']))[0]));t.start();time.sleep(.12);assert t.is_alive();c.execute('commit');t.join(3);assert out[0]['status']=='deleted' and out[0]['cancellation_confirmed'] and count(c)==0
@test
def cancellation_after_role_revocation_cannot_remove_protected_live_row():
 a,c=new('Преподаватель');o=create(teacher=True);st(c,a,o,'ok')
 admin.execute("update user_profiles set role='Студент' where user_id=%s",(a,));r=st(c,a,delete(o,include_teacher=True),'conflict');assert not r['cancellation_confirmed'] and not tomb(a,o['incarnation']);assert count(c)==0
 admin.execute("update user_profiles set role='Преподаватель' where user_id=%s",(a,));assert count(c)==1
@test
def cancellation_of_absent_protected_draft_must_wait_for_teacher_permission():
 a,c=new('Преподаватель');o=create(teacher=True);q=delete(o,include_teacher=True)
 admin.execute("update user_profiles set role='Студент' where user_id=%s",(a,));r=st(c,a,q,'conflict');assert not r['cancellation_confirmed']
 admin.execute("update user_profiles set role='Преподаватель' where user_id=%s",(a,));assert st(c,a,q,'conflict')['cancellation_confirmed'];st(c,a,o,'conflict')
@test
def private_cancel_receipt_and_tombstones_not_readable_by_authenticated():
 a,c=new();o=create();st(c,a,delete(o),'deleted');denied(lambda:c.execute('select cancellation_confirmed from neoscan_library_private.operations'));denied(lambda:c.execute('select * from neoscan_library_private.tombstones'))

def guard(a,i):
 return admin.execute('select coalesce(bool_or(historical_create_block),false) from neoscan_library_private.operations where user_id=%s and incarnation=%s',(a,i)).fetchone()[0]
@test
def historical_guard_is_not_cancellation_confirmation_and_blocks_altered_retry():
 assert guard(a3,old3['incarnation']) and not tomb(a3,old3['incarnation'])
 assert not admin.execute('select cancellation_confirmed from neoscan_library_private.operations where user_id=%s and operation_id=%s',(a3,q3['operation_id'])).fetchone()[0]
 st(c4,a3,dict(kind='fence',operation_id=uid(),include_teacher=False),'fenced')
 st(c4,a3,create('different',old3['incarnation'],gen=2),'conflict')
 st(c4,a3,create('doc',gen=2),'ok');assert count(c4)==1
@test
def historical_guard_is_account_scoped():
 b,d=new();st(d,b,create('other',old3['incarnation']),'ok');assert count(d)==1
@test
def in_flight_request_during_cutover_cannot_insert():
 assert cutover_waited and not worker.is_alive(),cutover
 assert cutover and (cutover[0].get('status')=='conflict' or cutover[0].get('sqlstate')=='40001'),cutover
 assert count(c5)==0;st(c5,a4,old4,'conflict')
@test
def live_protected_historical_conflict_not_marked_or_deleted():
 assert not guard(a5,protected['incarnation']) and not tomb(a5,protected['incarnation'])
 assert not st(c6,a5,protected_q,'conflict')['cancellation_confirmed']
 admin.execute("update user_profiles set role='Преподаватель' where user_id=%s",(a5,))
 assert count(c6)==1;st(c6,a5,update(protected),'ok')
@test
def direct_insert_guard_defense_in_depth():
 denied(lambda:admin.execute("insert into public.user_documents(id,user_id,incarnation,name,ext,content) values('guarded',%s,%s,'guarded.txt','txt','synthetic')",(a4,old4['incarnation'])),'40001')
 assert count(c5)==0
@test
def repeat_migration_does_not_reclassify_new_conflict():
 a,c=new();o=create(teacher=True);q=delete(o,include_teacher=True)
 assert not st(c,a,q,'conflict')['cancellation_confirmed'];assert not guard(a,o['incarnation'])
 before=admin.execute('select count(*) from neoscan_library_private.operations where historical_create_block').fetchone()[0]
 admin.execute(xr_sql)
 assert not guard(a,o['incarnation']);assert guard(a3,old3['incarnation'])
 assert before==admin.execute('select count(*) from neoscan_library_private.operations where historical_create_block').fetchone()[0]
 admin.execute("update user_profiles set role='Преподаватель' where user_id=%s",(a,))
 st(c,a,o,'ok')
@test
def new_guard_metadata_is_private():
 a,c=new();denied(lambda:c.execute('select historical_create_block from neoscan_library_private.operations'))
 assert not admin.execute("select has_function_privilege('authenticated','neoscan_library_private.guard_historical_create()','execute')").fetchone()[0]

passed=0
for fn in tests:
 try:fn();print('PASS',fn.__name__,flush=True);passed+=1
 except Exception as e:print('FAIL',fn.__name__,str(e),flush=True)
print(f'INDEPENDENT SQL {passed}/{len(tests)} PASS',flush=True)
sys.exit(0 if passed==len(tests) else 1)
