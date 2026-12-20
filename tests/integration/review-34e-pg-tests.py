import os, psycopg, pathlib, uuid, json, threading, time, sys, traceback
from psycopg.types.json import Jsonb
BASE=pathlib.Path(__file__).resolve().parent
ROOT=BASE.parent.parent
DSN='host=127.0.0.1 port=55439 dbname=postgres user=postgres connect_timeout=3'
def connect():return psycopg.connect(DSN,autocommit=True)
admin=connect()
assert admin.execute("select to_regclass('public.user_documents') is null and to_regnamespace('auth') is null").fetchone()[0], "Refusing to initialize a nonempty test database"
for f in ['review-afa-local-schema.sql','review-34e/supabase/migrations/20261220124804_teacher_document_provenance.sql']:
 admin.execute((BASE/f if not f.startswith('review-34e/') else ROOT/f.removeprefix('review-34e/')).read_text())
legacy=str(uuid.uuid4())
admin.execute('insert into auth.users(id) values(%s)',(legacy,))
admin.execute("insert into user_documents(id,user_id,name,ext,content) values('legacy',%s,'legacy.txt','txt','original')",(legacy,))
admin.execute((ROOT/'supabase/migrations/20261220195454_document_integrity_protocol.sql').read_text())
admin.execute((ROOT/'supabase/migrations/20261220200925_document_library_generation.sql').read_text())
admin.execute(pathlib.Path(os.environ['GR_MIGRATION_PATH']).read_text() if 'GR_MIGRATION_PATH' in os.environ else next((ROOT/'supabase/migrations').glob('*_document_cancel_incarnation.sql')).read_text())
admin.execute(pathlib.Path(os.environ['XR_MIGRATION_PATH']).read_text() if 'XR_MIGRATION_PATH' in os.environ else next((ROOT/'supabase/migrations').glob('*_historical_incarnation_guard.sql')).read_text())
print('PostgreSQL',admin.execute('select version()').fetchone()[0],flush=True)
try:
 admin.execute((ROOT/'tests/sql/library-integrity-rollback.sql').read_text())
 print('OFFICIAL SQL ROLLBACK PASS',flush=True)
except Exception as e:
 print('OFFICIAL SQL ROLLBACK FAIL',str(e),flush=True);admin.execute('rollback');raise
def uid():return str(uuid.uuid4())
def user(role='Студент'):
 a=uid();admin.execute('insert into auth.users(id) values(%s)',(a,));admin.execute('update user_profiles set role=%s where user_id=%s',(role,a));return a
def auth(a):
 c=connect();c.execute('set role authenticated');c.execute("select set_config('request.jwt.claim.sub',%s,false)",(a,));return c
def create(id='doc',inc=None,text='original',teacher=False,generation=1):
 return dict(kind='create',generation=generation,operation_id=uid(),id=id,incarnation=inc or uid(),payload=dict(name='qa.txt',ext='txt',content=text,teacher_derived=teacher))
def update(c,rev=1,text='new'):
 return dict(c,kind='update',operation_id=uid(),expected_revision=rev,payload=dict(c['payload'],content=text))
def delete(c,rev=1,**kw):
 return dict(kind='delete',operation_id=uid(),id=c['id'],incarnation=c['incarnation'],expected_revision=rev,**kw)
def fence(c,a,teacher=False):
 o=dict(kind='fence',operation_id=uid(),include_teacher=teacher);r=st(c,a,o,'fenced');return o,r
def clear(c,a,teacher=False):
 f,r=fence(c,a,teacher);return dict(kind='clear',operation_id=uid(),include_teacher=teacher,fence_id=f['operation_id'])
def rpc(c,a,*ops):
 return c.execute('select public.library_mutate_v1(%s,%s)',(a,Jsonb(ops))).fetchone()[0]
def st(c,a,o,s):
 r=rpc(c,a,o)[0];assert r['status']==s,r;return r
def count(c):return c.execute('select count(*) from user_documents').fetchone()[0]
def new():a=user();return a,auth(a)
def denied(fn,code='42501'):
 try:fn()
 except psycopg.Error as e:assert e.sqlstate==code,e;return
 raise AssertionError('operation unexpectedly allowed')
tests=[]
def test(fn):tests.append(fn);return fn
@test
def migration_preserves_existing():
 r=admin.execute("select content,revision,incarnation from user_documents where user_id=%s",(legacy,)).fetchone();assert r[0]=='original' and r[1]==1 and r[2]
@test
def rls_and_rpc_owner_isolation():
 a,c=new();b,d=new();o=create();st(c,a,o,'ok');assert count(d)==0;denied(lambda:rpc(d,a,o));assert count(c)==1
@test
def anonymous_and_legacy_denied():
 a,c=new();o=create();st(c,a,o,'ok');denied(lambda:c.execute("delete from user_documents"));denied(lambda:c.execute("update user_documents set content='x'"));denied(lambda:c.execute('select * from neoscan_library_private.operations'));d=connect();d.execute('set role anon');denied(lambda:rpc(d,a,o))
@test
def receipt_exact_replay_and_mismatch():
 a,c=new();o=create();r=st(c,a,o,'ok');s=st(c,a,o,'ok');assert s['replayed'] and r['row']==s['row'];denied(lambda:rpc(c,a,dict(o,payload=dict(o['payload'],content='x'))),'22023')
@test
def true_concurrent_cas():
 a,c=new();d=auth(a);o=create();st(c,a,o,'ok');u=update(o,text='A');v=update(o,text='B');c.execute('begin');st(c,a,u,'ok');out=[]
 def worker():out.append(rpc(d,a,v)[0])
 t=threading.Thread(target=worker);t.start();time.sleep(.12);assert t.is_alive(),'second transaction did not block';c.execute('commit');t.join(3);assert not t.is_alive() and out[0]['status']=='conflict',out;assert c.execute('select content,revision from user_documents').fetchone()==('A',2)
@test
def true_concurrent_duplicate_operation():
 a,c=new();d=auth(a);o=create();c.execute('begin');st(c,a,o,'ok');out=[]
 t=threading.Thread(target=lambda:out.append(rpc(d,a,o)[0]));t.start();time.sleep(.12);assert t.is_alive();c.execute('commit');t.join(3);assert out[0]['replayed'] and count(c)==1
@test
def role_revocation_serialized_and_no_replay_leak():
 a=user('Преподаватель');c=auth(a);o=create(teacher=True);st(c,a,o,'ok');admin.execute("update user_profiles set role='Студент' where user_id=%s",(a,));assert count(c)==0;assert st(c,a,o,'conflict')['row'] is None;st(c,a,update(o),'conflict');st(c,a,delete(o,include_teacher=True),'conflict')
@test
def update_delete_replacement_cas():
 a,c=new();o=create();st(c,a,o,'ok');st(c,a,delete(o),'deleted');st(c,a,update(o),'conflict');replacement=create();st(c,a,replacement,'ok');st(c,a,delete(o),'conflict');assert count(c)==1
@test
def absent_delete_blocks_late_create():
 a,c=new();o=create();st(c,a,delete(o),'deleted');st(c,a,o,'conflict');assert count(c)==0
@test
def clear_replay_after_commit_keeps_new():
 a,c=new();st(c,a,create(),'ok');q=clear(c,a);st(c,a,q,'cleared');st(c,a,create('new',generation=2),'ok');assert st(c,a,q,'cleared')['replayed'];assert count(c)==1
@test
def clear_retry_before_commit_must_not_remove_new_save():
 a,c=new();st(c,a,create(),'ok');q=clear(c,a) # first request never reached server
 st(c,a,create('new',generation=2),'ok');st(c,a,q,'cleared');assert c.execute("select count(*) from user_documents where id='new'").fetchone()[0]==1,'retry deleted a document created after original clear intent'
@test
def late_create_after_clear_must_not_resurrect_pending_document():
 a,c=new();o=create();st(c,a,clear(c,a),'cleared');st(c,a,o,'conflict');assert count(c)==0
@test
def clear_preexisting_legacy_incarnation_never_reused():
 c=auth(legacy);row=c.execute("select incarnation from user_documents where id='legacy'").fetchone();st(c,legacy,clear(c,legacy),'cleared');o=create('legacy',str(row[0]),generation=2);st(c,legacy,o,'conflict')
@test
def invalid_batch_rolls_back():
 a,c=new();o=create();bad=create('bad');bad['payload']['content']='x'*1000001;denied(lambda:rpc(c,a,o,bad),'23514');assert count(c)==0;st(c,a,o,'ok')
@test
def create_duplicate_live_incarnation_returns_conflict():
 a,c=new();o=create();st(c,a,o,'ok');st(c,a,create('different',o['incarnation']),'conflict')
@test
def protected_clear_preserves_student_hidden_rows():
 a=user('Преподаватель');c=auth(a);st(c,a,create(teacher=True),'ok');st(c,a,create('personal'),'ok');admin.execute("update user_profiles set role='Студент' where user_id=%s",(a,));st(c,a,clear(c,a,True),'cleared');assert count(c)==0;assert admin.execute('select count(*) from user_documents where user_id=%s',(a,)).fetchone()[0]==1
@test
def real_lock_role_revocation_before_mutation():
 a=user('Преподаватель');c=auth(a);d=connect();d.execute('begin');d.execute("update user_profiles set role='Студент' where user_id=%s",(a,));out=[];t=threading.Thread(target=lambda:out.append(rpc(c,a,create(teacher=True))[0]));t.start();time.sleep(.12);assert t.is_alive();d.execute('commit');t.join(3);assert out[0]['status']=='conflict'
# New independent generation-specific tests, no JS helper used.
@test
def fence_replayed_after_other_fence_retains_original_cutoff():
 a,c=new();f,r=fence(c,a);assert r['generation']==2 and r['cutoff']==1
 g,s=fence(c,a);assert s['generation']==3 and s['cutoff']==2
 t=st(c,a,f,'fenced');assert t['replayed'] and t['cutoff']==1 and t['generation']==3
@test
def concurrent_fences_same_op_only_advance_once():
 a,c=new();d=auth(a);f=dict(kind='fence',operation_id=uid(),include_teacher=False)
 c.execute('begin');r=st(c,a,f,'fenced');out=[]
 t=threading.Thread(target=lambda:out.append(rpc(d,a,f)[0]));t.start();time.sleep(.12);assert t.is_alive()
 c.execute('commit');t.join(3);assert out[0]['replayed'] and out[0]['cutoff']==r['cutoff']==1 and out[0]['generation']==2
@test
def concurrent_create_old_generation_waits_for_fence_and_conflicts():
 a,c=new();d=auth(a);c.execute('begin');f,r=fence(c,a);out=[]
 t=threading.Thread(target=lambda:out.append(rpc(d,a,create())[0]));t.start();time.sleep(.12);assert t.is_alive()
 c.execute('commit');t.join(3);assert out[0]['status']=='conflict' and count(c)==0
@test
def concurrent_new_generation_create_retained_by_delayed_clear():
 a,c=new();d=auth(a);st(c,a,create(),'ok');q=clear(c,a);c.execute('begin');st(c,a,q,'cleared');out=[]
 t=threading.Thread(target=lambda:out.append(rpc(d,a,create('new',generation=2))[0]));t.start();time.sleep(.12);assert t.is_alive()
 c.execute('commit');t.join(3);assert out[0]['status']=='ok' and count(c)==1
@test
def fence_rollback_does_not_advance_generation_or_pin_receipt():
 a,c=new();f=dict(kind='fence',operation_id=uid(),include_teacher=False);c.execute('begin');st(c,a,f,'fenced');c.execute('rollback')
 r=st(c,a,dict(kind='generation',operation_id=uid()),'generation');assert r['generation']==1
 r=st(c,a,f,'fenced');assert not r['replayed'] and r['cutoff']==1 and r['generation']==2
@test
def fence_cross_account_and_scope_mismatch_rejected():
 a,c=new();b,d=new();f,r=fence(c,a);q=dict(kind='clear',operation_id=uid(),fence_id=f['operation_id'],include_teacher=False)
 st(d,b,q,'conflict');st(c,a,dict(q,include_teacher=True),'conflict')
 denied(lambda:rpc(d,a,q));denied(lambda:d.execute('select * from neoscan_library_private.generations'));denied(lambda:d.execute('select * from neoscan_library_private.tombstones'))
@test
def two_clear_fences_out_of_order_keep_latest_generation():
 a,c=new();st(c,a,create('first'),'ok');q1=clear(c,a);st(c,a,create('second',generation=2),'ok');q2=clear(c,a);st(c,a,create('third',generation=3),'ok')
 st(c,a,q2,'cleared');st(c,a,q1,'cleared');assert c.execute('select id from user_documents').fetchall()==[('third',)]
@test
def clear_includes_rows_outside_25_row_window():
 a,c=new();ops=[create('row'+str(i)) for i in range(25)];assert all(r['status']=='ok' for r in rpc(c,a,*ops));st(c,a,create('26'),'ok');st(c,a,clear(c,a),'cleared');assert count(c)==0
@test
def generation_and_role_revocation_scope_protect_teacher_rows():
 a=user('Преподаватель');c=auth(a);st(c,a,create(teacher=True),'ok');q=clear(c,a,True);admin.execute("update user_profiles set role='Студент' where user_id=%s",(a,));st(c,a,q,'cleared');assert admin.execute('select count(*) from user_documents where user_id=%s',(a,)).fetchone()[0]==1
@test
def delete_conflict_for_uncommitted_incarnation_should_prevent_late_create():
 a,c=new();old=create('same');other=create('same');st(c,a,other,'ok')
 st(c,a,delete(old),'conflict');st(c,a,delete(other),'deleted')
 st(c,a,old,'conflict') # the discarded draft's original request must not resurrect
@test
def legacy_unfenced_create_and_clear_fail_closed():
 a,c=new();o=create();st(c,a,o,'ok');bad=create('bad');bad.pop('generation')
 st(c,a,bad,'conflict');st(c,a,dict(kind='clear',operation_id=uid(),include_teacher=False),'conflict');assert count(c)==1
@test
def fence_replay_and_concurrent_generation():
 a,c=new();d=auth(a);old=create();st(c,a,old,'ok')
 f=dict(kind='fence',operation_id=uid(),include_teacher=False)
 c.execute('begin');r=st(c,a,f,'fenced');out=[]
 t=threading.Thread(target=lambda:out.append(rpc(d,a,create('late'))[0]));t.start();time.sleep(.12);assert t.is_alive();c.execute('commit');t.join(3);assert out[0]['status']=='conflict'
 assert st(c,a,f,'fenced')['cutoff']==r['cutoff']==1
 st(c,a,create('new',generation=2),'ok')
 st(c,a,dict(kind='clear',operation_id=uid(),fence_id=f['operation_id'],include_teacher=False),'cleared')
 assert c.execute('select id from user_documents').fetchall()==[('new',)]
@test
def foreign_fence_and_scope_mismatch_denied():
 a,c=new();b,d=new();q=clear(c,a);st(d,b,create(),'ok')
 st(d,b,dict(q,operation_id=uid()),'conflict');st(c,a,dict(q,operation_id=uid(),include_teacher=True),'conflict');assert count(d)==1
@test
def old_cutoff_cannot_erase_new_generation_even_with_new_clear_id():
 a,c=new();st(c,a,create(),'ok');q=clear(c,a);st(c,a,q,'cleared');st(c,a,create('new',generation=2),'ok')
 st(c,a,dict(q,operation_id=uid()),'cleared');assert count(c)==1
@test
def private_generation_and_tombstone_inaccessible():
 a,c=new();denied(lambda:c.execute('select * from neoscan_library_private.generations'));denied(lambda:c.execute('select * from neoscan_library_private.tombstones'))

@test
def cancellation_receipt_and_replacement():
 a,c=new();old=create();other=create();st(c,a,other,'ok');q=delete(old)
 r=st(c,a,q,'conflict');assert r['cancellation_confirmed'];assert st(c,a,q,'conflict')['cancellation_confirmed'];assert count(c)==1
 st(c,a,delete(other),'deleted');st(c,a,old,'conflict')
@test
def cancellation_never_marks_live_incarnation_at_other_id():
 a,c=new();o=create();st(c,a,o,'ok');q=delete(dict(o,id='other'));r=st(c,a,q,'conflict');assert not r['cancellation_confirmed'];assert count(c)==1
@test
def cancellation_never_marks_live_newer_revision():
 a,c=new();o=create();st(c,a,o,'ok');st(c,a,update(o),'ok');r=st(c,a,delete(o),'conflict');assert not r['cancellation_confirmed'];assert count(c)==1
@test
def cancellation_is_account_scoped():
 a,c=new();b,d=new();o=create();assert st(c,a,delete(o),'deleted')['cancellation_confirmed'];st(d,b,o,'ok')
@test
def cancellation_replays_legacy_conflict_receipt():
 a,c=new();old=create();other=create();st(c,a,other,'ok');q=delete(old);st(c,a,q,'conflict')
 admin.execute('delete from neoscan_library_private.tombstones where user_id=%s and incarnation=%s',(a,old['incarnation']))
 admin.execute('update neoscan_library_private.operations set cancellation_confirmed=false where user_id=%s and operation_id=%s',(a,q['operation_id']))
 assert st(c,a,q,'conflict')['cancellation_confirmed'];st(c,a,delete(other),'deleted');st(c,a,old,'conflict')
@test
def cancellation_serializes_with_delayed_create():
 a,c=new();d=auth(a);o=create();c.execute('begin');assert st(c,a,delete(o),'deleted')['cancellation_confirmed']
 out=[];t=threading.Thread(target=lambda:out.append(rpc(d,a,o)[0]));t.start();time.sleep(.12);assert t.is_alive();c.execute('commit');t.join(3);assert out[0]['status']=='conflict';assert count(c)==0
@test
def cancellation_transaction_rollback_allows_create():
 a,c=new();o=create();c.execute('begin');st(c,a,delete(o),'deleted');c.execute('rollback');st(c,a,o,'ok')
passed=0
for fn in tests:
 try:fn();print('PASS',fn.__name__,flush=True);passed+=1
 except Exception as e:print('FAIL',fn.__name__,str(e),flush=True)
print(f'INDEPENDENT SQL {passed}/{len(tests)} PASS',flush=True)

sys.exit(0 if passed==len(tests) else 1)
