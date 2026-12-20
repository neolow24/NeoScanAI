// Upgrade old Supabase VM test doubles to the versioned RPC contract.
// Original assertions and deferred/error hooks are kept; the old upsert/insert
// calls here are instrumentation for the legacy spies, never application code.
const {randomUUID,webcrypto}=require('node:crypto');
function installLibraryProtocol(sb,getUid){
 let records=new Map(),external=false,seq=0;
 const receipts=new Map(),seen=new Set(),requests=[],generations=new Map();
 const key=(uid,id)=>uid+'|'+id;
 const rawFrom=sb.from.bind(sb),rawRpc=sb.rpc.bind(sb);
 const normalize=(r,uid)=>{
  const k=key(r.user_id||uid,r.id),old=records.get(k);
  const same=old&&(!r.created_at||r.created_at===old.created_at);
  return {...r,user_id:r.user_id||uid,incarnation:r.incarnation||(same?old.incarnation:randomUUID()),revision:r.revision||(same?old.revision:1),library_generation:r.library_generation||(same?old.library_generation:generations.get(r.user_id||uid))||1,created_at:r.created_at||(same?old.created_at:'mock-'+(++seq))};
 };
 function seed(items){return items.map(item=>{
  const row=normalize({id:item.id,name:item.name,ext:item.ext,size:item.size,time:item.time,last_score:item.lastScore,content:item.content,teacher_derived:!!item.teacherDerived,created_at:item.createdAt,incarnation:item.incarnation,revision:item.serverRevision,library_generation:item.libraryGeneration},getUid());
  records.set(key(row.user_id,row.id),row);
  return {...item,incarnation:row.incarnation,serverRevision:row.revision,libraryGeneration:row.library_generation,createdAt:row.created_at};
 });}
 sb.from=function(table){
  const q=rawFrom(table);
  if(table!=='user_documents'||!q.then)return q;
  const then=q.then.bind(q);
  q.then=(resolve,reject)=>then(r=>{
   if(q.op==='select'&&Array.isArray(r?.data)){
    r={...r,data:r.data.map(x=>{
     if(!x.id)return x;
     const row=normalize(x,q.filters?.user_id||getUid());
     if(!external&&x.content!==undefined)records.set(key(row.user_id,row.id),row);
     return row;
    })};
   }
   return resolve(r);
  },reject);
  return q;
 };
 sb.rpc=async function(name,...args){
  if(name!=='library_mutate_v1')return rawRpc(name,...args);
  const {p_user_id:uid,p_operations:ops}=args[0];requests.push(...ops);
  if(uid!==getUid())return {error:{message:'account mismatch'}};
  let generation=generations.get(uid)||1;
  const result=[],writes=[],writeOps=[];
  for(const op of ops){
   const k=key(uid,op.id),receipt=receipts.get(key(uid,op.operation_id)),row=records.get(k);
   if(op.kind==='generation'){result.push({operation_id:op.operation_id,status:'generation',generation});continue;}
   if(receipt){
    if(JSON.stringify(receipt.op)!==JSON.stringify(op))return {error:{message:'operation mismatch'}};
    const same=row&&row.incarnation===receipt.row?.incarnation&&row.revision===receipt.row?.revision;
    result.push({operation_id:op.operation_id,status:receipt.status==='ok'&&!same?'conflict':receipt.status,replayed:true,cutoff:receipt.cutoff,row:receipt.status==='ok'&&same?row:null});
    continue;
   }
   if(op.kind==='fence'){const cutoff=generation;generation++;generations.set(uid,generation);receipts.set(key(uid,op.operation_id),{op,status:'fenced',cutoff});result.push({operation_id:op.operation_id,status:'fenced',cutoff});continue;}
   const fence=op.kind==='clear'?receipts.get(key(uid,op.fence_id)):null;
   if(op.kind==='clear'&&(!fence||fence.status!=='fenced'||!!fence.op.include_teacher!==!!op.include_teacher)){result.push({operation_id:op.operation_id,status:'conflict'});continue;}
   if(op.kind==='create'||op.kind==='update'){
    const valid=op.kind==='create'?op.generation===generation&&!row&&!seen.has(key(uid,op.incarnation)):row&&row.incarnation===op.incarnation&&row.revision===op.expected_revision;
    if(!valid){result.push({operation_id:op.operation_id,status:'conflict',row:null});continue;}
    const value={...op.payload,id:op.id,user_id:uid,incarnation:op.incarnation,revision:op.kind==='create'?1:row.revision+1,library_generation:op.kind==='create'?generation:row.library_generation,created_at:row?.created_at||'mock-'+(++seq)};
    writes.push(value);writeOps.push(op);continue;
   }
   let expected=op.expected_revision;
   if(op.after_operation_id){const prior=receipts.get(key(uid,op.after_operation_id));if(prior?.row?.incarnation===op.incarnation)expected=prior.row.revision;}
   if(op.kind==='delete'&&row&&(row.incarnation!==op.incarnation||row.revision!==expected)){
    result.push({operation_id:op.operation_id,status:'conflict',row:null});continue;
   }
   let q=rawFrom('user_documents').delete().eq('user_id',uid);
   if(op.kind==='delete')q=q.eq('id',op.id);
   if(!op.include_teacher)q=q.eq('teacher_derived',false);
   // Legacy delete spies do not know about generations; preserve newer rows
   // in the synthetic external map, including on ambiguous responses.
   const newer=op.kind==='clear'?[...records].filter(([,r])=>r.user_id===uid&&(r.library_generation||1)>fence.cutoff):[];
   const response=await q;
   if(external)for(const [rk,r] of newer)if(!records.has(rk))records.set(rk,r);
   if(response.error)return response;
   if(!external){if(op.kind==='delete')records.delete(k);else for(const [rk,r] of records)if(r.user_id===uid&&(r.library_generation||1)<=fence.cutoff&&(op.include_teacher||!r.teacher_derived))records.delete(rk);}
   const status=op.kind==='clear'?'cleared':'deleted';
   if(op.kind==='delete')seen.add(key(uid,op.incarnation));
   receipts.set(key(uid,op.operation_id),{op,status});result.push({operation_id:op.operation_id,status,row:null});
  }
  if(writes.length){
   const q=rawFrom('user_documents');
   const response=await (writeOps.every(o=>o.source==='import')&&q.insert?q.insert(writes):q.upsert(writes));
   for(let i=0;i<writes.length;i++){
    const value=writes[i],op=writeOps[i],k=key(uid,value.id);
    if(!response.error&&!external)records.set(k,value);
    const actual=records.get(k);
    if(!response.error||actual?.incarnation===value.incarnation&&actual.revision===value.revision){
     seen.add(key(uid,value.incarnation));receipts.set(key(uid,op.operation_id),{op,status:'ok',row:value});
    }
    result.push({operation_id:op.operation_id,status:'ok',row:actual&&actual.incarnation===value.incarnation?actual:value});
   }
   if(response.error)return response;
  }
  return {data:ops.map(op=>({...result.find(r=>r.operation_id===op.operation_id),generation}))};
 };
 return {seed,requests,attach(rows){records=rows;external=true;},webcrypto};
}
module.exports={installLibraryProtocol};
