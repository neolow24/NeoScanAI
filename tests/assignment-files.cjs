const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'assets/js/assignment-files.js'),'utf8');
function harness(){
 const nodes=new Map(),uploadCalls=[],toasts=[];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',addEventListener(){},replaceChildren(){},classList:{add(){},remove(){},toggle(){}},disabled:false});return nodes.get(id)};
 let release=null;
 const ctx=vm.createContext({currentUser:{id:'A'},currentProfile:{role:'Преподаватель'},document:{getElementById:node},
  lucide:{createIcons(){}},formatBytes:x=>String(x),escapeHtml:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  showToast:(...a)=>toasts.push(a),crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000001'},classroomState:{teacherRooms:[],studentRoom:null,inStudentMode:false},
  sb:{storage:{from:()=>({upload:async(path,file,options)=>{uploadCalls.push({path,file,options});if(release)await release;return {error:null}}})}}});
 vm.runInContext(source,ctx);
 return {ctx,node,uploadCalls,toasts,run:code=>vm.runInContext(code,ctx),delay:p=>release=p};
}
test('only supported nonempty files <=10 MiB accepted; limit 5; duplicate rejected',()=>{
 const h=harness();
 h.run("attachTaskFiles([{name:'evil.html',size:1},{name:'empty.pdf',size:0},{name:'huge.pdf',size:10485761},{name:'../bad.pdf',size:1},...Array.from({length:7},(_,i)=>({name:'task'+i+'.pdf',size:10,lastModified:i}))])");
 assert.equal(h.run('draftTaskFiles.length'),5);assert.ok(h.toasts.length);
 h.run('removeTaskFile(1)');h.run("attachTaskFiles([{name:'task0.pdf',size:10,lastModified:0}])");assert.equal(h.run('draftTaskFiles.length'),4);
 assert.equal(h.run("taskFileInfo({name:'full.DOCX',size:10485760}).mime"),'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
 assert.equal(h.run("taskFileInfo({name:'test.constructor',size:1})"),null);
});
test('original bytes are uploaded with explicit content type and manifest, without upsert',async()=>{
 const h=harness();h.run("globalThis.file={name:'task.pdf',size:42};globalThis.paths=[]");
 const manifest=await h.run('uploadAssignmentFiles([file],assignmentSnapshot(),paths)');
 assert.equal(manifest[0].size,42);assert.equal(manifest[0].name,'task.pdf');assert.equal(h.uploadCalls[0].file,h.ctx.file);
 assert.equal(h.uploadCalls[0].options.upsert,false);assert.equal(h.uploadCalls[0].options.contentType,'application/pdf');
});
test('late upload after account change cannot publish manifest or continue uploading other files',async()=>{
 const h=harness();let done;h.delay(new Promise(r=>done=r));
 const p=h.run("uploadAssignmentFiles([{name:'a.pdf',size:1},{name:'b.pdf',size:1}],assignmentSnapshot(),[])");
 h.run("currentUser={id:'B'};assignmentFileGeneration++");done();
 await assert.rejects(p,/Сессия изменилась/);assert.equal(h.uploadCalls.length,1);
});
test('teacher file resolution checks ownership, student resolution checks active room',()=>{
 const h=harness();h.run("classroomState.teacherRooms=[{id:'r',teacher_id:'A',task_files:[{path:'A/file.pdf',name:'file.pdf',mime:'application/pdf'}]}]");
 assert.ok(h.run("resolveTaskFile('teacher','r',0)"));h.run("currentUser={id:'B'};currentProfile={role:'Студент'}");
 assert.equal(h.run("resolveTaskFile('teacher','r',0)"),null);
 assert.equal(h.run("resolveTaskFile('student','r',0)"),null);
 h.run("classroomState.inStudentMode=true;classroomState.studentRoom=classroomState.teacherRooms[0]");
 assert.ok(h.run("resolveTaskFile('student','r',0)"));assert.equal(h.run("resolveTaskFile('student','other',0)"),null);
});
test('task file name in room UI escaped and office files are download-only',()=>{
 const h=harness();const html=h.run("taskFileRows({id:'r',task_files:[{name:'<x>.docx',path:'A/file.docx',mime:TASK_FILE_TYPES.docx,size:10}]},'student')");
 assert.ok(html.includes('&lt;x>'));assert.ok(!html.includes('<x>'));assert.ok(!html.includes('preview-task-file'));assert.ok(html.includes('download-task-file'));
});
