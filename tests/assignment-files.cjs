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
test('task file name is escaped and Word preview is supported',()=>{
 const h=harness();const html=h.run("taskFileRows({id:'r',task_files:[{name:'<x>.docx',path:'A/file.docx',mime:TASK_FILE_TYPES.docx,size:10}]},'student')");
 assert.ok(html.includes('&lt;x>'));assert.ok(!html.includes('<x>'));assert.ok(html.includes('preview-task-file'));assert.ok(html.includes('download-task-file'));
});

test('strict room: original download only during preparation, regular room unaffected',()=>{
 const h=harness();h.run("classroomState.studentRoom={id:'r',strict_exam:true,task_files:[{path:'x',name:'file.docx',mime:TASK_FILE_TYPES.docx}]};classroomState.preparingExam=true");
 assert.ok(h.run("taskFileRows(classroomState.studentRoom,'student')").includes('download-task-file'));
 h.run('classroomState.preparingExam=false');
 assert.ok(!h.run("taskFileRows(classroomState.studentRoom,'student')").includes('download-task-file'));
 assert.ok(h.run("taskFileRows(classroomState.studentRoom,'student')").includes('preview-task-file'));
 assert.ok(h.run("taskFileRows(classroomState.studentRoom,'teacher')").includes('download-task-file'));
 h.run('classroomState.studentRoom.strict_exam=false');assert.ok(h.run("taskFileRows(classroomState.studentRoom,'student')").includes('download-task-file'));
});

function examHarness(){
 const nodes=new Map(),listeners={},calls=[],toasts=[];
 const node=id=>{if(!nodes.has(id)){const classes=new Set();nodes.set(id,{value:'',innerHTML:'',textContent:'',disabled:false,addEventListener(){},replaceChildren(){},focus(){},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x),contains:x=>classes.has(x)}})}return nodes.get(id)};
 const room={id:'room',room_code:'ABCDEFGHJK',title:'Test',strict_exam:true,task_files:[{path:'x',name:'task.docx',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}]};
 const ctx=vm.createContext({setTimeout,clearTimeout,currentUser:{id:'student'},currentProfile:{role:'Студент'},document:{getElementById:node,hidden:false,addEventListener:(type,fn)=>listeners[type]=fn},window:{addEventListener(){}},lucide:{createIcons(){}},formatBytes:x=>String(x),escapeHtml:String,showToast:(...a)=>toasts.push(a),sb:{auth:{getSession:async()=>({data:{session:{access_token:'token',user:{id:'student'}}}})},rpc:async(name)=>{calls.push(name);return {data:name==='get_room_by_code'?room:true}},storage:{from:()=>({download:async()=>{calls.push('download');return {data:{}}}})}}});
 vm.runInContext(fs.readFileSync(path.join(root,'assets/js/classroom.js'),'utf8'),ctx);
 vm.runInContext(source,ctx);vm.runInContext("classroomState.inStudentMode=true",ctx);
 node('stu-room-code').value=room.room_code;
 return {room,ctx,node,listeners,calls,toasts,run:code=>vm.runInContext(code,ctx)};
}
test('strict attachment room waits for explicit start; tab leave before start harmless and after start fails',async()=>{
 const h=examHarness();await h.run('verifyStudentRoomCode()');
 assert.equal(h.run('classroomState.preparingExam'),true);
 assert.equal(h.run('classroomState.examLocked'),false);
 assert.ok(h.node('stu-answer-area').classList.contains('hidden'));
 h.ctx.document.hidden=true;h.listeners.visibilitychange();assert.deepEqual(h.calls,['get_room_by_code']);
 h.run('startPreparedExam()');assert.equal(h.run('classroomState.examLocked'),false);
 h.ctx.document.hidden=false;
 h.run('studentTaskFileRequests.set(classroomState.studentRoom,1);startPreparedExam()');
 assert.equal(h.run('classroomState.examLocked'),false);
 h.run('studentTaskFileRequests.set(classroomState.studentRoom,0);startPreparedExam()');
 assert.equal(h.run('classroomState.examLocked'),true);
 assert.equal(h.run('classroomState.preparingExam'),false);
 assert.ok(!h.node('stu-answer-area').classList.contains('hidden'));
 await h.run("accessTaskFile({stopPropagation(){}},{dataset:{scope:'student',roomId:'room',index:'0'}},false)");
 assert.ok(!h.calls.includes('download'));
 h.ctx.document.hidden=true;h.listeners.visibilitychange();await new Promise(r=>setImmediate(r));
 assert.ok(h.calls.includes('fail_exam_room_on_leave'));assert.equal(h.run('classroomState.examFinished'),true);
});
test('strict room without files locks immediately; non-strict room remains unchanged',async()=>{
 const h=examHarness();h.room.task_files=[];await h.run('verifyStudentRoomCode()');
 assert.equal(h.run('classroomState.examLocked'),true);
 assert.equal(h.run('classroomState.preparingExam'),false);
 assert.ok(!h.node('stu-answer-area').classList.contains('hidden'));
 const g=examHarness();g.room.strict_exam=false;await g.run('verifyStudentRoomCode()');
 assert.equal(g.run('classroomState.examLocked'),false);assert.equal(g.run('classroomState.preparingExam'),false);
 assert.ok(g.node('stu-task-files').innerHTML.includes('download-task-file'));
});

test('shared link waits for initial auth and then opens only the requested room',async()=>{
 const h=examHarness();let ready;
 h.ctx.roomAuthReady=new Promise(resolve=>ready=resolve);
 h.run('currentUser=null');
 const pending=h.run('verifyStudentRoomCode()');
 assert.equal(h.node('stu-check-room-btn').disabled,true);
 assert.deepEqual(h.calls,[]);
 h.run("currentUser={id:'student'};assignmentFileGeneration++");ready();await pending;
 assert.equal(h.run('classroomState.studentRoom.id'),'room');
 assert.equal(h.node('stu-check-room-btn').disabled,false);
 assert.deepEqual(h.calls,['get_room_by_code']);
});
test('auth generation change during lookup ignores old response but restores button',async()=>{
 const h=examHarness();let release;
 h.ctx.sb.rpc=()=>new Promise(resolve=>release=resolve);
 const pending=h.run('verifyStudentRoomCode()');await new Promise(r=>setImmediate(r));
 h.run('assignmentFileGeneration++');release({data:h.room});await pending;
 assert.equal(h.run('classroomState.studentRoom'),null);
 assert.equal(h.node('stu-check-room-btn').disabled,false);
 assert.equal(h.node('stu-check-room-btn').textContent,'Проверить код');
});
test('failed RPC and timeout do not permanently disable room verification',async()=>{
 const h=examHarness();h.ctx.sb.rpc=async()=>{throw Error('network offline')};
 await h.run('verifyStudentRoomCode()');
 assert.equal(h.node('stu-check-room-btn').disabled,false);
 assert.equal(h.toasts.at(-1)[0],'network offline');
 h.ctx.setTimeout=(fn,ms)=>setTimeout(fn,Math.min(ms,10));
 h.ctx.sb.rpc=()=>new Promise(()=>{});
 await h.run('verifyStudentRoomCode()');
 assert.equal(h.node('stu-check-room-btn').disabled,false);
 assert.match(h.toasts.at(-1)[0],/Время ожидания/);
});
test('guest keeps code and successful login resumes the requested room',async()=>{
 const h=examHarness();h.run('currentUser=null');
 h.ctx.sb.auth.getSession=async()=>({data:{session:null}});
 h.ctx.openAccountEntry=async()=>{h.calls.push('login')};
 await h.run('verifyStudentRoomCode()');
 assert.equal(h.node('stu-check-room-btn').disabled,false);
 assert.equal(h.run('classroomState.roomAwaitingLoginCode'),h.room.room_code);
 h.ctx.sb.auth.getSession=async()=>({data:{session:{access_token:'token',user:{id:'student'}}}});
 h.run("currentUser={id:'student'};resumeStudentRoomAfterLogin()");
 await new Promise(r=>setImmediate(r));
 assert.equal(h.run('classroomState.studentRoom.id'),'room');
 assert.deepEqual(h.calls,['login','get_room_by_code']);
});
test('reset cancels stale request without disabling subsequent checks',async()=>{
 const h=examHarness();let release;h.ctx.sb.rpc=()=>new Promise(resolve=>release=resolve);
 const pending=h.run('verifyStudentRoomCode()');await new Promise(r=>setImmediate(r));
 h.run('resetStudentSessionUI()');release({data:h.room});await pending;
 assert.equal(h.run('classroomState.studentRoom'),null);assert.equal(h.node('stu-check-room-btn').disabled,false);
});
