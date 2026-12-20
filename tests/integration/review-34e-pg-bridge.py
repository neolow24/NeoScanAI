import json,sys,psycopg
from psycopg.types.json import Jsonb
d=json.load(sys.stdin)
with psycopg.connect('host=127.0.0.1 port=55439 dbname=postgres user=postgres connect_timeout=3',autocommit=True) as c:
 a=d['uid']
 if d['mode']=='init':
  c.execute('insert into auth.users(id) values(%s) on conflict do nothing',(a,))
  print('{}');sys.exit()
 c.execute('set role authenticated')
 c.execute("select set_config('request.jwt.claim.sub',%s,false)",(a,))
 if d['mode']=='rpc':
  try: r=c.execute('select public.library_mutate_v1(%s,%s)',(d['target'],Jsonb(d['ops']))).fetchone()[0];print(json.dumps({'data':r}))
  except psycopg.Error as e:print(json.dumps({'error':{'message':str(e),'code':e.sqlstate}}))
 elif d['mode']=='select':
  if d.get('ids') is not None:
   r=c.execute("select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from public.user_documents d where id=any(%s)",(d['ids'],)).fetchone()[0]
   print(json.dumps({'data':r}));sys.exit()
  r=c.execute('select coalesce(jsonb_agg(to_jsonb(d) order by created_at desc),\'[]\'::jsonb) from (select * from public.user_documents order by created_at desc limit 25) d').fetchone()[0]
  print(json.dumps({'data':r}))
