const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../assets/js/collections.js'),'utf8');
test('archive produces complete UTF-8 uncompressed ZIP entries with central directory',async()=>{
 const ctx=vm.createContext({Blob,TextEncoder});
 vm.runInContext(src.replace('globalThis.NeoCollections.init();',''),ctx);
 const files=[{name:'1-Аружан/work.txt',text:'Қазақша text'},{name:'1-Аружан/report.txt',text:'Отчёт'}];
 const bytes=Buffer.from(await ctx.NeoCollections.zip(files).arrayBuffer());
 let p=0;
 for(const f of files){
  assert.equal(bytes.readUInt32LE(p),0x04034b50);
  const len=bytes.readUInt16LE(p+26), size=bytes.readUInt32LE(p+18);
  assert.equal(bytes.subarray(p+30,p+30+len).toString(),f.name);
  assert.equal(bytes.subarray(p+30+len,p+30+len+size).toString(),f.text);
  p+=30+len+size;
 }
 assert.equal(bytes.readUInt32LE(p),0x02014b50);
 assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
 assert.equal(bytes.readUInt16LE(bytes.length-12),2);
 assert.equal(bytes.readUInt32LE(bytes.length-6),p);
});
test('archive entry points and styles are present; folder deletion is non-cascading',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 for(const id of ['collections-open','collections-save-result','collections-dialog','collections-zip','collections-export'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 const sql=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261221181248_review_collections.sql'),'utf8');
 assert.match(sql,/foreign key \(user_id,collection_id\).*on delete no action/);
 assert.equal((sql.match(/enable row level security/g)||[]).length,2);
});
