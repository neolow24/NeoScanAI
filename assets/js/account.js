let currentUser = null;
let currentProfile = null;
let isPasswordRecoveryFlow = false;
let accountSessionGeneration=0,profileLoadGeneration=0,privilegedAccessGeneration=0;
let accountIdentity=null,recoveryIntent=null,recoveryRequestGeneration=0;
let libraryRevision=0,libraryReadGeneration=0,authFormGeneration=0,passwordChangePending=null,forgotRequest=null,creditRevision=0;
const libraryPendingMutations=new Set();
let libraryMutationQueue=Promise.resolve(),libraryRoleRefresh=null;
// User-initiated imports and mutations have a separate intent from cloud reads
// and queue completion. A later action may supersede a not-yet-dispatched import.
let libraryIntentGeneration=0;
const protectedLibraryIds=new Set();
// Confirmed records live in state.library; unsaved drafts never enter that list.
const libraryDrafts=new Map();
// Record identity is separate from its reusable imported ID and survives our own saves.
// A fresh import or changed cloud snapshot gets a fresh identity.
const libraryRecordTokens=new WeakMap();
const libraryDeleteOps=new Map();
const libraryDeletionIntents=new WeakSet();
let libraryClearOp=null,libraryGeneration=null;
function libraryUUID(){return globalThis.crypto.randomUUID();}
function libraryPayload(item){return {name:item.name,ext:item.ext,size:item.size||'',time:item.time||'',last_score:typeof item.lastScore==='number'?item.lastScore:null,content:item.content,teacher_derived:item.teacherDerived===true};}
function cloudLibraryItem(d){return {id:d.id,name:d.name,ext:d.ext,size:d.size,time:d.time,lastScore:d.last_score,content:d.content,teacherDerived:d.teacher_derived===true,createdAt:d.created_at,incarnation:d.incarnation,serverRevision:d.revision,libraryGeneration:d.library_generation};}
function libraryVersion(item){return item?.incarnation&&Number.isSafeInteger(item.serverRevision)&&item.serverRevision>0;}
function libraryOperation(kind,item,extra={}){return {operation_id:libraryUUID(),kind,id:item.id,incarnation:item.incarnation,...extra};}
async function libraryMutate(snap,ops){
    if(!accountSnapshotCurrent(snap))throw Error('Сессия изменилась');
    const {data,error}=await sb.rpc('library_mutate_v1',{p_user_id:snap.uid,p_operations:ops});
    if(error)throw error;
    if(!Array.isArray(data)||data.length!==ops.length)throw Error('Сервер не подтвердил операцию медиатеки');
    const results=data.map((result,i)=>{
        const op=ops[i];
        const expected=({clear:'cleared',delete:'deleted',generation:'generation',fence:'fenced'})[op.kind]||'ok';
        if(!Number.isSafeInteger(result.generation)||result.generation<1)throw Error('Некорректное поколение медиатеки');
        if(result.status==='fenced'&&(!Number.isSafeInteger(result.cutoff)||result.cutoff<1||result.cutoff>=result.generation))throw Error('Некорректная граница очистки');
        if(result.operation_id!==op.operation_id||![expected,'conflict'].includes(result.status))throw Error('Некорректное подтверждение медиатеки');
        if(result.cancellation_confirmed!==undefined&&typeof result.cancellation_confirmed!=='boolean')throw Error('Некорректное подтверждение отмены');
        if(result.status==='ok'&&(!result.row||result.row.user_id!==snap.uid||result.row.id!==op.id||result.row.incarnation!==op.incarnation||!libraryVersion(cloudLibraryItem(result.row))))throw Error('Некорректная версия медиатеки');
        return result;
    });
    if(accountSnapshotCurrent(snap))libraryGeneration=Math.max(libraryGeneration||0,...results.map(r=>r.generation));
    return results;
}
// A pending fence must be resolved before a new create is dispatched. Replays
// retain their original generation even when the current generation advances.
async function ensureLibraryFence(snap,attempt){
    if(attempt.cutoff!==undefined)return;
    if(!attempt.dispatched){attempt.dispatched=true;for(const item of state.library)attempt.records.set(item.id,libraryRecordToken(item));}
    const [r]=await libraryMutate(snap,[attempt.fence]);
    if(!accountSnapshotCurrent(snap)||libraryClearOp!==attempt||r.status!=='fenced')throw Error('Граница очистки не подтверждена');
    attempt.cutoff=r.cutoff;
}
async function libraryCreateGeneration(snap){
    if(libraryClearOp)await ensureLibraryFence(snap,libraryClearOp);
    if(libraryGeneration===null)await libraryMutate(snap,[{kind:'generation',operation_id:libraryUUID()}]);
    if(!accountSnapshotCurrent(snap)||libraryGeneration===null)throw Error('Поколение медиатеки не подтверждено');
    return libraryGeneration;
}
function pendingLibraryDelete(item){return item&&libraryDeleteOps.get(item.incarnation);}
function libraryClearBlocks(item,token){
    const attempt=libraryClearOp;
    if(!attempt||!item||!token||(!attempt.op.include_teacher&&(item.teacherDerived||protectedLibraryIds.has(item.id))))return false;
    return attempt.records.get(item.id)===token||libraryRecordToken(attempt.drafts.get(item.id)?.item)===token;
}
let teacherLibraryGeneration=0;
function libraryRecord(id){return libraryDrafts.get(id)?.item||state.library.find(x=>x.id===id);}
function libraryRecordToken(item){
    if(!item)return null;
    if(!libraryRecordTokens.has(item))libraryRecordTokens.set(item,{});
    return libraryRecordTokens.get(item);
}
function withLibraryRecordToken(item,token){if(token)libraryRecordTokens.set(item,token);return item;}
function sameLibraryPayload(a,b){
    return !!a&&!!b&&['id','name','ext','content'].every(k=>a[k]===b[k])&&
        (a.size||'')===(b.size||'')&&(a.time||'')===(b.time||'')&&
        (a.lastScore??null)===(b.lastScore??null)&&!!a.teacherDerived===!!b.teacherDerived;
}
function cloudRecordMatches(a,b){return sameLibraryPayload(a,b)&&a.incarnation===b.incarnation&&a.serverRevision===b.serverRevision;}
function forkLibraryDraft(id,draft){
    const copy={...draft.item,id:'doc_'+libraryUUID(),incarnation:libraryUUID(),createdAt:undefined,serverRevision:undefined};
    libraryDrafts.delete(id);
    libraryDrafts.set(copy.id,{item:copy,status:'failed',revision:0});
    rememberProtectedItems([copy]);
    if(state.currentDocId===id){state.currentDocId=copy.id;invalidateDocumentArtifacts();}
    showToast('Документ изменился на сервере. Ваш черновик сохранён отдельно как копия.','warning');
}
function reconcileLibraryDraft(item,previous){
    const draft=libraryDrafts.get(item.id);
    if(!draft)return item;
    // A replacement is not proof of cancellation of an unconfirmed create.
    if(!draft.base&&pendingLibraryDelete(draft.item))return item;
    // A read may confirm the exact operation only when its incarnation and revision match.
    const pending=draft.pendingOp;
    const target=pending?.kind==='create'?1:pending?.expected_revision+1;
    if(pending&&item.incarnation===pending.incarnation&&item.serverRevision===target&&sameLibraryPayload(draft.lastAttempt,item)){
        withLibraryRecordToken(item,libraryRecordToken(draft.item));
        draft.pendingOp=null;draft.base=item;
        if(sameLibraryPayload(draft.item,item))libraryDrafts.delete(item.id);
        else draft.item=withLibraryRecordToken({...draft.item,createdAt:item.createdAt,serverRevision:item.serverRevision},libraryRecordToken(draft.item));
        return item;
    }
    if(cloudRecordMatches(previous,item))return withLibraryRecordToken(item,libraryRecordToken(previous));
    forkLibraryDraft(item.id,draft);
    return item;
}
function updateLibraryDraftFromEditor(){
    const draft=libraryDrafts.get(state.currentDocId);
    if(!draft)return;
    const content=document.getElementById('source-input').value;
    if(content===draft.item.content)return;
    draft.item=withLibraryRecordToken({...draft.item,content,size:formatBytes(new Blob([content]).size),lastScore:null},libraryRecordToken(draft.item));
    draft.revision++;renderLibrary();
}
function reconcileLibraryDeleteJournals(items){
    // A confirmed replacement proves the old incarnation cannot be current.
    // Absence in the 25-row read does not prove deletion; leave that receipt retryable.
    for(const item of items)for(const [inc,pending] of libraryDeleteOps){
        if(pending.op.id===item.id&&inc!==item.incarnation){
            const draft=libraryDrafts.get(item.id);
            if(!draft||draft.base||draft.item.incarnation!==inc)libraryDeleteOps.delete(inc);
        }
    }
}
function commitLibraryRecords(items){
    reconcileLibraryDeleteJournals(items);
    rememberProtectedItems(items);
    const incoming=new Map(items.map(item=>[item.id,item]));
    state.library=visibleLibraryItems([...items.filter(item=>!state.library.some(old=>old.id===item.id)),...state.library.map(item=>incoming.get(item.id)||item)]).slice(0,25);
    libraryRevision++;renderLibrary();
}
function beginLibraryIntent(){if(typeof cancelOcrPreview==='function')cancelOcrPreview();return ++libraryIntentGeneration;}
function libraryIntentCurrent(intent){return intent===libraryIntentGeneration;}
function rememberProtectedItems(items){for(const item of items)if(item.teacherDerived===true)protectedLibraryIds.add(item.id);}
function visibleLibraryItems(items){return items.filter(item=>!(item.teacherDerived||protectedLibraryIds.has(item.id))||currentProfile?.role==='Преподаватель');}
function beginLibraryMutation(){libraryRevision++;const marker={};libraryPendingMutations.add(marker);return marker;}
function endLibraryMutation(marker){
    if(libraryPendingMutations.delete(marker))libraryRevision++;
    if(!libraryPendingMutations.size&&libraryRoleRefresh){const snap=libraryRoleRefresh;libraryRoleRefresh=null;if(accountSnapshotCurrent(snap))void syncLibraryFromCloud().catch(()=>{});}
}
function queueLibraryMutation(snap,operation){
    const marker=beginLibraryMutation();
    const task=libraryMutationQueue.then(()=>accountSnapshotCurrent(snap)?operation():{cancelled:true});
    libraryMutationQueue=task.catch(()=>{});
    return task.finally(()=>endLibraryMutation(marker));
}
const accountRequestControllers=new Set();
let roleMutationSerial=0,latestRoleMutation=0;
const roleMutations=new Set();
function beginRoleMutation(snap){
    const op={snap,id:++roleMutationSerial};latestRoleMutation=op.id;roleMutations.add(op);profileLoadGeneration++;return op;
}
function roleMutationCurrent(op){return !!op&&roleMutations.has(op)&&op.id===latestRoleMutation&&accountSnapshotCurrent(op.snap);}
function finishRoleMutation(op){
    if(!op||!roleMutations.delete(op)||!accountSnapshotCurrent(op.snap))return;
    profileLoadGeneration++;
    if(!roleMutations.size)markCreditReconcile(op.snap);
}
function restrictPendingRoleGrant(profile){
    if(!profile||!roleMutations.size)return profile;
    return {...profile,
        role:profile.role==='Преподаватель'&&currentProfile?.role!=='Преподаватель'?(currentProfile?.role||'Студент'):profile.role,
        is_admin:!!profile.is_admin&&!!currentProfile?.is_admin,
        is_super_admin:!!profile.is_super_admin&&!!currentProfile?.is_super_admin};
}
let creditOperationSerial=0,latestCreditOperation=0,creditReconcileNeeded=false,creditReconcileScheduled=false;
const creditOperations=new Set();
function beginCreditOperation(snap){
    const op={snap,id:++creditOperationSerial};
    if(accountSnapshotCurrent(snap)){
        if(creditOperations.size)creditReconcileNeeded=true;
        creditOperations.add(op);creditRevision++;
    }
    return op;
}
function scheduleCreditReconcile(snap){
    if(!accountSnapshotCurrent(snap)||creditOperations.size||creditReconcileScheduled||!creditReconcileNeeded)return;
    creditReconcileScheduled=true;
    setTimeout(()=>{
        if(!accountSnapshotCurrent(snap))return;
        creditReconcileScheduled=false;
        if(creditOperations.size)return;
        creditReconcileNeeded=false;
        void loadUserProfile().then(profile=>{if(!profile&&accountSnapshotCurrent(snap))creditReconcileNeeded=true;}).catch(()=>{if(accountSnapshotCurrent(snap))creditReconcileNeeded=true;});
    },0);
}
function finishCreditOperation(op){
    if(!op||!creditOperations.delete(op))return;
    creditRevision++;scheduleCreditReconcile(op.snap);
}
function markCreditReconcile(snap){if(accountSnapshotCurrent(snap)){creditReconcileNeeded=true;scheduleCreditReconcile(snap);}}
let authEntryRequest=null;
function beginAuthEntry(email){
    if(accountSwitchPending||authEntryRequest||recoveryIntent)return null;
    const request={email:email.toLowerCase(),generation:authFormGeneration,snap:workspaceSnapshot(),accepted:null};
    authEntryRequest=request;return request;
}
function authEntryCurrent(request,session){
    if(authEntryRequest!==request||accountSwitchPending||recoveryIntent||request.generation!==authFormGeneration)return false;
    if(request.accepted)return !!session&&accountSessionKey(session)===request.accepted&&accountIdentity===request.accepted&&session.user?.id===currentUser?.id;
    return workspaceSnapshotCurrent(request.snap);
}
function workspaceSnapshot(){return accountSnapshot();}
function workspaceSnapshotCurrent(s){return !accountSwitchPending&&currentUser?.id===s.uid&&accountSessionGeneration===s.generation&&accountIdentity===s.identity;}
function requireWorkspace(s){if(!workspaceSnapshotCurrent(s))throw Object.assign(new Error('Сессия изменилась'),{name:'SessionChangedError'});}
function requireSession(s,session){requireWorkspace(s);if(!s.uid||!s.identity||session?.user?.id!==s.uid||accountSessionKey(session)!==s.identity||!session.access_token)throw new Error('Сессия не подтверждена');}
function trackAccountRequest(controller){accountRequestControllers.add(controller);return controller;}
function clearWorkspaceData(){
    authFormGeneration++;authEntryRequest=null;passwordChangePending=null;forgotRequest=null;roleMutations.clear();latestRoleMutation=0;creditRevision++;creditOperations.clear();latestCreditOperation=0;creditReconcileNeeded=false;creditReconcileScheduled=false;libraryRevision++;libraryReadGeneration++;beginLibraryIntent();protectedLibraryIds.clear();libraryDrafts.clear();libraryDeleteOps.clear();libraryClearOp=null;libraryGeneration=null;libraryRoleRefresh=null;libraryPendingMutations.clear();libraryMutationQueue=Promise.resolve();
    const forgot=document.getElementById("forgot-submit-btn");if(forgot)forgot.disabled=false;
    if(typeof invalidateRedeemPromo==='function')invalidateRedeemPromo();
    for(const c of accountRequestControllers)c.abort();accountRequestControllers.clear();
    if(typeof resetPrivateWorkspace==='function')resetPrivateWorkspace();
    for(const id of ['login-password','reg-password','login-email','reg-email','reg-name','forgot-email','room-create-title','room-create-task','cab-name','cab-meta']){const el=document.getElementById(id);if(el){el.value='';if(id.startsWith('cab-'))el.textContent='';}}
    if(typeof invalidateAssignmentFileSession==='function')invalidateAssignmentFileSession();
}
function applySessionCredits(s,credits,op=null){
    if(!accountSnapshotCurrent(s)||!Number.isFinite(credits))return false;
    if(op&&op.id<latestCreditOperation){markCreditReconcile(s);return false;}
    if(op)latestCreditOperation=op.id;
    creditRevision++;
    if(!currentProfile)currentProfile={user_id:s.uid};
    currentProfile.credits=credits;updateCreditsUI();return true;
}
function accountSessionKey(session){return typeof authSessionIdentity==='function'?authSessionIdentity(session):session?.user?.id||null;}
function accountSnapshot(){return {uid:currentUser?.id,generation:accountSessionGeneration,identity:accountIdentity};}
function accountSnapshotCurrent(s){return !!s.uid&&workspaceSnapshotCurrent(s);}
function privilegedSnapshot(){return {...accountSnapshot(),privileged:privilegedAccessGeneration};}
function privilegedSnapshotCurrent(s){return accountSnapshotCurrent(s)&&s.privileged===privilegedAccessGeneration;}
function clearRecoveryIntent(){
    const active=!!recoveryIntent||isPasswordRecoveryFlow;
    recoveryIntent=null;isPasswordRecoveryFlow=false;recoveryRequestGeneration++;
    if(typeof pendingRecoverySession!=='undefined')pendingRecoverySession=null;
    for(const id of ['recovery-new-pass','recovery-confirm-pass','cab-new-pass']){const el=document.getElementById(id);if(el)el.value='';}
    const hint=document.getElementById('recovery-email-hint');if(hint)(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(hint, '') : hint.textContent='');
    const btn=document.getElementById('recovery-submit-btn');if(btn){btn.disabled=false;(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(btn, 'Сохранить новый пароль') : btn.textContent='Сохранить новый пароль');}
    if(active)document.getElementById('auth-modal')?.classList?.add('hidden');
}
function clearPrivilegedAccess({admin=true,owner=true,teacher=false}={}){
    privilegedAccessGeneration++;
    if(admin&&typeof invalidateAdminUsers==='function')invalidateAdminUsers();
    if(owner&&typeof invalidateOwnerPromos==='function')invalidateOwnerPromos();
    if(teacher&&typeof classroomState!=='undefined'){
        classroomState.teacherRooms=[];classroomState.activeRoomId=null;classroomState.activeRoomMeta=null;classroomState.activeSubmissions=[];
        if(typeof clearTeacherSubmissionDetails==='function')clearTeacherSubmissionDetails();
        for(const id of ['room-create-title','room-create-task']){const el=document.getElementById(id);if(el)el.value='';}
        for(const id of ['teacher-rooms-list','teacher-submissions-tbody','teacher-submissions-title','teacher-submissions-count']){const el=document.getElementById(id);if(el)el.textContent='';}
        document.getElementById('teacher-submissions-panel')?.classList?.add('hidden');
    }
}
function applyAccountProfile(profile){
    const prev=currentProfile;currentProfile=profile;
    const lostAdmin=!!prev?.is_admin&&!profile?.is_admin;
    const lostOwner=!!prev?.is_super_admin&&!profile?.is_super_admin;
    const lostTeacher=prev?.role==='Преподаватель'&&profile?.role!=='Преподаватель';
    if(lostAdmin||lostOwner||lostTeacher){clearPrivilegedAccess({admin:lostAdmin||lostOwner,owner:lostOwner,teacher:lostTeacher});if(lostTeacher&&typeof invalidateAssignmentFileSession==='function')invalidateAssignmentFileSession();}
    if(lostTeacher)teacherLibraryGeneration++;
    if(lostTeacher&&typeof state!=='undefined'){
        rememberProtectedItems(state.library);for(const [id,draft] of libraryDrafts)if(draft.item.teacherDerived||protectedLibraryIds.has(id))libraryDrafts.delete(id);state.library=visibleLibraryItems(state.library);libraryRevision++;renderLibrary();
    }
    if(typeof state!=='undefined'&&profile?.role==='Преподаватель'&&prev?.role!=='Преподаватель'){
        const snap=accountSnapshot();setTimeout(()=>{if(!accountSnapshotCurrent(snap)||currentProfile?.role!=='Преподаватель')return;if(libraryPendingMutations.size)libraryRoleRefresh=snap;else void syncLibraryFromCloud().catch(()=>{});},0);
    }
    updateCreditsUI();updateAuthHeaderUI();
}
let cabinetGeneration = 0;
let accountSwitchPending = false;
let cabinetSection = "cab-profile-section";
let resolveRoomAuthReady;
const roomAuthReady = new Promise(resolve=>{resolveRoomAuthReady=resolve;});

function openPasswordRecoveryModal() {
    if(!recoveryIntent?.identity||!accountSnapshotCurrent(recoveryIntent))return;
    closeCabinetModal();
    switchAuthView('recovery');
    const hint = document.getElementById('recovery-email-hint');
    if (hint) {
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(hint, currentUser?.email
            ? `Ссылка подтверждена для ${currentUser.email}. Придумайте новый пароль.`
            : 'Ссылка подтверждена. Придумайте и сохраните новый пароль для вашего аккаунта.') : hint.textContent = currentUser?.email
            ? `Ссылка подтверждена для ${currentUser.email}. Придумайте новый пароль.`
            : 'Ссылка подтверждена. Придумайте и сохраните новый пароль для вашего аккаунта.');
    }
    const newPassEl = document.getElementById('recovery-new-pass');
    const confPassEl = document.getElementById('recovery-confirm-pass');
    if (newPassEl) newPassEl.value = '';
    if (confPassEl) confPassEl.value = '';
    document.getElementById('auth-modal')?.classList.remove('hidden');
    lucide.createIcons();
    setTimeout(() => newPassEl?.focus(), 80);
}

let initialAuthSettled=false;
async function initAuth() {
    if (!sb) {
        state.library = [];
        renderLibrary();
        updateCreditsUI();
        initialAuthSettled=true;resolveRoomAuthReady();
        return;
    }

    // Если пользователь перешел по просроченной или уже использованной ссылке сброса
    if (_AUTH_URL_ERROR) {
        const msg = _AUTH_URL_ERROR.code === 'otp_expired'
            ? 'Ссылка для сброса пароля устарела или уже использована. Запросите новое письмо.'
            : `Ошибка ссылки восстановления: ${_AUTH_URL_ERROR.description || _AUTH_URL_ERROR.error}`;
        showToast(msg, 'warning');
        switchAuthView('forgot');
        document.getElementById('auth-modal')?.classList.remove('hidden');
        try { history.replaceState(null, '', window.location.pathname); } catch (_) {}
    }

    // Подписываемся на события авторизации ДО getSession(), чтобы точно поймать PASSWORD_RECOVERY
    sb.auth.onAuthStateChange((event, session) => {
        const prevUserId=currentUser?.id||null;
        const nextIdentity=accountSessionKey(session);
        const nextUserId=session?.user?.id||null;
        const identityChanged=prevUserId!==nextUserId || accountIdentity!==nextIdentity;
        if(identityChanged){
            const initialShare=(!initialAuthSettled && !prevUserId && event==='INITIAL_SESSION' && typeof captureStartupShare==='function')?captureStartupShare():null;
            if(typeof startupShare!=='undefined')startupShare=null;
            const entry=authEntryRequest;
            const expectedEntry=entry&&!entry.accepted&&entry.generation===authFormGeneration&&event==='SIGNED_IN'&&nextIdentity&&session.user?.email?.toLowerCase()===entry.email;
            accountSessionGeneration++;profileLoadGeneration++;clearWorkspaceData();
            if(expectedEntry){entry.accepted=nextIdentity;entry.generation=authFormGeneration;authEntryRequest=entry;}
            // Preserve the freshly received recovery event; never preserve a stale form.
            const incomingRecovery=!!nextUserId&&!!nextIdentity&&(event==='PASSWORD_RECOVERY'||(typeof pendingRecoverySession!=='undefined'&&pendingRecoverySession===nextIdentity));
            clearRecoveryIntent();
            clearPrivilegedAccess({teacher:true});
            if(prevUserId&&typeof classroomState!=='undefined')resetStudentSessionUI();
            currentProfile=null;
            currentUser=session?.user||null;accountIdentity=nextIdentity;
            closeCabinetModal();
            memoryAnalysisCache.clear();state.library=[];state.currentDocId=null;renderLibrary();updateCreditsUI();
            if(initialShare&&!incomingRecovery&&!accountSwitchPending)applySharedDocument(initialShare);
            if(incomingRecovery&&!accountSwitchPending){recoveryIntent=accountSnapshot();isPasswordRecoveryFlow=true;openPasswordRecoveryModal();}
        } else {
            currentUser=session?.user||null;accountIdentity=nextIdentity;
            if(event==='PASSWORD_RECOVERY'&&currentUser&&nextIdentity&&!accountSwitchPending){recoveryIntent=accountSnapshot();isPasswordRecoveryFlow=true;openPasswordRecoveryModal();}
        }
        updateAuthHeaderUI();

        if (currentUser) {
            const authSnapshot=accountSnapshot();
            setTimeout(() => {
                if (accountSnapshotCurrent(authSnapshot)) void Promise.all([loadUserProfile(), syncLibraryFromCloud()]);
            }, 0);
        } else {
            currentProfile = null;
            state.library = [];
            state.currentDocId = null;
            if (typeof classroomState !== 'undefined') {
                classroomState.teacherRooms = [];
                classroomState.activeRoomId = null;
                classroomState.activeRoomMeta = null;
                classroomState.activeSubmissions = [];
            }
            document.getElementById('teacher-submissions-panel')?.classList.add('hidden');
            renderLibrary();
            updateCreditsUI();
        }
    });

    const initGeneration=accountSessionGeneration;
    let session=null,sessionError=null;
    try {const result=await sb.auth.getSession();session=result.data?.session||null;sessionError=result.error;}
    catch(error){sessionError=error;}
    const initIdentity=accountSessionKey(session);
    const initialShare=!initialAuthSettled&&!currentUser&&typeof captureStartupShare==='function'?captureStartupShare():null;initialAuthSettled=true;
    if(initGeneration!==accountSessionGeneration&&accountIdentity!==initIdentity){resolveRoomAuthReady();return;}
    if((currentUser?.id||null)!==(session?.user?.id||null)||accountIdentity!==initIdentity){
        const pending=typeof pendingRecoverySession!=='undefined'&&pendingRecoverySession===initIdentity?pendingRecoverySession:null;
        const hadUser=!!currentUser;
        accountSessionGeneration++;profileLoadGeneration++;
        if(typeof document!=='undefined'){clearWorkspaceData();clearRecoveryIntent();clearPrivilegedAccess({teacher:true});if(hadUser&&typeof resetStudentSessionUI==='function')resetStudentSessionUI();}
        if(pending&&typeof pendingRecoverySession!=='undefined')pendingRecoverySession=pending;
        currentProfile=null;
    }
    currentUser=session?.user||null;accountIdentity=initIdentity;
    if(initialShare&&currentUser&&!accountSwitchPending&&!_IS_RECOVERY_URL&&!(typeof pendingRecoverySession!=='undefined'&&pendingRecoverySession))applySharedDocument(initialShare);
    if(currentUser&&accountIdentity&&!accountSwitchPending&&typeof pendingRecoverySession!=='undefined'&&pendingRecoverySession===accountIdentity&&!recoveryIntent){
        recoveryIntent=accountSnapshot();isPasswordRecoveryFlow=true;openPasswordRecoveryModal();
    }
    updateAuthHeaderUI();
    // Do not make shared-room entry wait for the profile or media library network requests.
    resolveRoomAuthReady();
    if (currentUser) {
        await Promise.all([loadUserProfile(), syncLibraryFromCloud()]);
        if (_IS_RECOVERY_URL && !isPasswordRecoveryFlow && !recoveryIntent)showToast('Сессия восстановления не подтверждена. Запросите новую ссылку.', 'warning');
    } else {
        currentProfile = null;
        state.library = [];
        renderLibrary();
        updateCreditsUI();
    }
    const switchUrl = new URL(window.location.href);
    const switchIntent = switchUrl.searchParams.get('switch_account');
    if (switchIntent === '1' || switchIntent === 'retry') {
        switchUrl.searchParams.delete('switch_account');
        history.replaceState(null, '', switchUrl.pathname + switchUrl.search + switchUrl.hash);
        if (switchIntent === '1' && !sessionError && !currentUser && !isPasswordRecoveryFlow) await openAccountEntry();
        else showToast('Не удалось подтвердить смену аккаунта. Повторите выход.', 'warning');
    }
}
window.addEventListener('DOMContentLoaded', initAuth);
window.addEventListener('focus',()=>{if(currentUser&&!accountSwitchPending&&(currentProfile?.is_admin||currentProfile?.is_super_admin||currentProfile?.role==='Преподаватель'||creditReconcileNeeded))void loadUserProfile().catch(()=>{});});

async function loadUserProfile() {
    if (!sb || !currentUser || accountSwitchPending) return null;

    const snap=accountSnapshot(),generation=++profileLoadGeneration,balanceVersion=creditRevision;
    const {data,error}=await sb.from('user_profiles').select('*').eq('user_id',snap.uid).maybeSingle();
    if(!accountSnapshotCurrent(snap)||generation!==profileLoadGeneration)return null;
    if(error)console.warn('Profile load error:',error.message);
    const profile=error?null:(data??null);
    if(profile&&(balanceVersion!==creditRevision||creditOperations.size)&&Number.isFinite(currentProfile?.credits))profile.credits=currentProfile.credits;
    applyAccountProfile(restrictPendingRoleGrant(profile));return currentProfile;
}

function updateCreditsUI() {
    const badge = document.getElementById('header-credits-badge');
    const badgeText = document.getElementById('header-credits-text');
    const cabCount = document.getElementById('cab-credits-count');

    if (currentUser) {
        const credits = typeof currentProfile?.credits === 'number' ? currentProfile.credits : 0;
        if (badgeText) (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(badgeText, `⚡ ${credits} кред.`) : badgeText.textContent = `⚡ ${credits} кред.`);
        if (badge) {
            (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(badge, "title", 'Ваш баланс кредитов. Нажмите, чтобы открыть кабинет.') : badge.title = 'Ваш баланс кредитов. Нажмите, чтобы открыть кабинет.');
            badge.className = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-300 dark:border-amber-500/30 transition';
        }
        if (cabCount) cabCount.textContent = credits;
    } else {
        if (badgeText) (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(badgeText, 'Гость (0 кред.)') : badgeText.textContent = 'Гость (0 кред.)');
        if (badge) {
            (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(badge, "title", 'Создайте аккаунт и получите 50 бесплатных кредитов') : badge.title = 'Создайте аккаунт и получите 50 бесплатных кредитов');
            badge.className = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200/80 text-slate-600 border border-[#E2E8F0] dark:bg-obsidian-card dark:hover:bg-obsidian-panel dark:text-zinc-400 dark:border-obsidian-border transition';
        }
    }
}

function updateAuthHeaderUI() {
    globalThis.NeoCollections?.access();
    const btn = document.getElementById('header-auth-btn');
    const label = document.getElementById('header-auth-label');
    if (!btn || !label) return;
    (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(btn, "title", 'Личный кабинет') : btn.title = 'Личный кабинет');
    updateCabinetAccess();

    if (currentUser) {
        const name = currentProfile?.full_name || currentUser.user_metadata?.full_name || currentUser.email.split('@')[0];
        label.textContent = name;
        btn.className = 'flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-[#E2E8F0] shadow-2xs dark:bg-obsidian-card dark:text-zinc-200 dark:border-obsidian-border dark:hover:bg-obsidian-panel transition';
    } else {
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(label, 'Войти') : label.textContent = 'Войти');
        btn.className = 'flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 shadow-2xs transition';
    }
}

const CABINET_SECTIONS = ['cab-profile-section', 'cab-teacher-section', 'cab-guide-section', 'cab-promo-section', 'cab-admin-section'];
function canOpenCabinetSection(id) {
    if (!currentUser || !CABINET_SECTIONS.includes(id)) return false;
    if (id === 'cab-teacher-section' || id === 'cab-guide-section') return currentProfile?.role === 'Преподаватель';
    if (id === 'cab-admin-section') return Boolean(currentProfile?.is_admin);
    return true;
}

function renderCabinetSection(requested) {
    cabinetSection = canOpenCabinetSection(requested) ? requested : 'cab-profile-section';
    CABINET_SECTIONS.forEach(id => {
        document.getElementById(id)?.classList.toggle('hidden', id !== cabinetSection || !canOpenCabinetSection(id));
        document.getElementById('tab-' + id)?.setAttribute('aria-pressed', String(id === cabinetSection));
    });
    const modalBox = document.getElementById('cabinet-modal')?.firstElementChild;
    if (modalBox) {
        modalBox.classList.remove('max-w-md', 'max-w-lg', 'max-w-2xl', 'max-w-3xl', 'max-w-4xl', 'max-w-5xl');
        modalBox.classList.add(cabinetSection === 'cab-admin-section' ? 'max-w-5xl' : (cabinetSection === 'cab-teacher-section' || cabinetSection === 'cab-guide-section') ? 'max-w-3xl' : 'max-w-lg');
    }
    const content = document.getElementById('cabinet-content');
    if (content) content.scrollTop = 0;
}

function updateCabinetAccess() {
    if(!currentUser||!currentProfile?.is_admin){if(typeof invalidateAdminUsers==='function')invalidateAdminUsers();}
    if(!currentUser||!currentProfile?.is_super_admin){if(typeof invalidateOwnerPromos==='function')invalidateOwnerPromos();}
    for (const id of CABINET_SECTIONS) {
        document.getElementById('tab-' + id)?.classList.toggle('hidden', !canOpenCabinetSection(id));
    }
    document.getElementById('neo-teacher-nav')?.classList.toggle('hidden', !canOpenCabinetSection('cab-teacher-section'));
    document.getElementById('neo-guide-nav')?.classList.toggle('hidden', !canOpenCabinetSection('cab-guide-section'));
    document.getElementById('neo-admin-nav')?.classList.toggle('hidden', !canOpenCabinetSection('cab-admin-section'));
    document.getElementById('owner-credit-promos')?.classList.toggle('hidden', !currentUser || !currentProfile?.is_super_admin);
    if (!canOpenCabinetSection(cabinetSection)) renderCabinetSection('cab-profile-section');
}

async function openAccountEntry(sectionId = 'cab-profile-section') {
    if (accountSwitchPending) return;
    const generation = ++cabinetGeneration;
    if (!sb) {
        showToast('Укажите SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY в assets/js/supabase-client.js', 'warning');
        return;
    }
    if (!currentUser) {
        switchAuthView('login');
        document.getElementById('auth-modal').classList.remove('hidden');
        lucide.createIcons();
        return;
    }

    const userId = currentUser.id;
    await loadUserProfile();
    if (currentUser?.id !== userId || generation !== cabinetGeneration) return;

    const name = currentProfile?.full_name || currentUser.user_metadata?.full_name || 'Пользователь';
    const role = currentProfile?.role || 'Пользователь';
    const cabinet = document.getElementById('cabinet-modal');
    document.getElementById('cab-avatar').textContent = name[0].toUpperCase();
    document.getElementById('cab-name').textContent = name;
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('cab-meta'), `${currentUser.email} • ${role}`) : document.getElementById('cab-meta').textContent = `${currentUser.email} • ${role}`);
    updateCreditsUI();
    updateCabinetAccess();
    renderCabinetSection(sectionId);
    cabinet.classList.remove('hidden');
    lucide.createIcons();

    if ((sectionId === 'cab-teacher-section' || sectionId === 'cab-guide-section') && cabinetSection !== sectionId) showToast('Классы доступны преподавателям', 'info');
    if (cabinetSection === 'cab-teacher-section') await loadTeacherRooms();
    else if (cabinetSection === 'cab-admin-section') await loadAdminUsers();
    else if (cabinetSection === 'cab-promo-section' && currentProfile?.is_super_admin) await loadCreditPromos();
}

function closeAuthModal() { authFormGeneration++; if(recoveryIntent)clearRecoveryIntent(); document.getElementById('auth-modal').classList.add('hidden'); }
function closeCabinetModal() {
    cabinetGeneration++;
    document.getElementById('cabinet-modal').classList.add('hidden');
    resetCreditPromoEditor();
}

function switchAuthView(view) {
    authFormGeneration++;
    if(view!=='recovery'&&recoveryIntent)clearRecoveryIntent();
    ['login', 'register', 'forgot', 'recovery'].forEach(v => {
        document.getElementById(`form-${v}`)?.classList.toggle('hidden', v !== view);
    });
    document.getElementById('auth-tabs')?.classList.toggle('hidden', view === 'forgot' || view === 'recovery');
    const titles = {
        login: 'Вход в NeoScanAI',
        register: 'Регистрация',
        forgot: 'Восстановление пароля',
        recovery: 'Смена пароля'
    };
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('auth-modal-title'), titles[view] || 'NeoScanAI') : document.getElementById('auth-modal-title').textContent = titles[view] || 'NeoScanAI');

    const activeCls = 'py-1.5 rounded-lg font-semibold bg-white dark:bg-obsidian-card text-slate-900 dark:text-zinc-100 shadow-2xs transition';
    const idleCls = 'py-1.5 rounded-lg font-semibold text-slate-500 dark:text-zinc-400 transition';
    document.getElementById('auth-tab-login').className = view === 'login' ? activeCls : idleCls;
    document.getElementById('auth-tab-register').className = view === 'register' ? activeCls : idleCls;
}

async function handleRegister(e) {
    e.preventDefault();
    const email=document.getElementById('reg-email').value.trim();
    const request=beginAuthEntry(email);if(!request)return;
    const password=document.getElementById('reg-password').value;
    const full_name=document.getElementById('reg-name').value.trim();
    try{
        const {data,error}=await sb.auth.signUp({email,password,options:{data:{full_name},emailRedirectTo:getAuthRedirectUrl()}});
        if(!authEntryCurrent(request,data?.session))return;
        if(error)return showToast(error.message,'warning');
        closeAuthModal();showToast('Письмо с подтверждением отправлено на вашу почту!','success');
        if(data?.session&&typeof resumeStudentRoomAfterLogin==='function')resumeStudentRoomAfterLogin();
    }catch(error){if(authEntryCurrent(request,null))showToast('Не удалось зарегистрироваться','warning');}
    finally{if(authEntryRequest===request)authEntryRequest=null;}
}

async function handleLogin(e) {
    e.preventDefault();
    const email=document.getElementById('login-email').value.trim();
    const request=beginAuthEntry(email);if(!request)return;
    const password=document.getElementById('login-password').value;
    try{
        const {data,error}=await sb.auth.signInWithPassword({email,password});
        if(!authEntryCurrent(request,data?.session))return;
        if(error)return showToast('Неверный email или пароль (или почта не подтверждена)','warning');
        closeAuthModal();showToast('Вы вошли в личный кабинет','success');
        if(typeof resumeStudentRoomAfterLogin==='function')resumeStudentRoomAfterLogin();
    }catch(error){if(authEntryCurrent(request,null))showToast('Не удалось войти','warning');}
    finally{if(authEntryRequest===request)authEntryRequest=null;}
}

async function handleForgotPassword(e) {
    e.preventDefault();
    if(accountSwitchPending)return;
    const email = document.getElementById('forgot-email').value.trim();
    const btn = document.getElementById('forgot-submit-btn');
    if(forgotRequest)return;
    const snap=workspaceSnapshot(),request=++authFormGeneration;forgotRequest=request;
    const valid=()=>workspaceSnapshotCurrent(snap)&&request===authFormGeneration;
    if (btn) btn.disabled = true;
    try {
        const { error } = await sb.auth.resetPasswordForEmail(email, {
            redirectTo: getAuthRedirectUrl()
        });
        if(!valid())return;
        if (error) return showToast(error.message, 'warning');
        closeAuthModal();
        showToast('Ссылка для смены пароля отправлена на вашу почту!', 'success');
    } catch {if(valid())showToast('Не удалось отправить письмо. Повторите попытку.','warning');}
    finally {
        if(forgotRequest===request){forgotRequest=null;if(btn)btn.disabled=false;}
    }
}

async function handleRecoveryPasswordSubmit(e) {
    e.preventDefault();
    if(!sb||passwordChangePending||!recoveryIntent?.identity||!accountSnapshotCurrent(recoveryIntent)||!isPasswordRecoveryFlow||document.getElementById('form-recovery')?.classList.contains('hidden'))return showToast('Сессия восстановления завершена. Запросите новую ссылку.','warning');
    const intent=recoveryIntent;
    const newPass = document.getElementById('recovery-new-pass').value;
    const confirmPass = document.getElementById('recovery-confirm-pass').value;
    const btn = document.getElementById('recovery-submit-btn');
    if(btn?.disabled)return;
    const request=++recoveryRequestGeneration;
    const stillCurrent=()=>request===recoveryRequestGeneration&&recoveryIntent===intent&&accountSnapshotCurrent(intent);

    if (newPass.length < 6) {
        return showToast('Пароль должен быть не короче 6 символов', 'warning');
    }
    if (newPass !== confirmPass) {
        return showToast('Пароли не совпадают — проверьте ввод', 'warning');
    }

    if (btn) {
        btn.disabled = true;
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(btn, 'Сохранение...') : btn.textContent = 'Сохранение...');
    }
    try {
        const {data:authData,error:authError}=await sb.auth.getSession();
        if(!stillCurrent())return;
        if(authError||accountSessionKey(authData?.session)!==intent.identity||authData?.session?.user?.id!==intent.uid){clearRecoveryIntent();return showToast('Сессия восстановления изменилась. Запросите новую ссылку.','warning');}
        const {error}=await updatePasswordForSession(authData.session,newPass);
        if(!stillCurrent())return;
        if(error)return showToast('Ошибка смены пароля: '+error.message,'warning');

        clearRecoveryIntent();
        try { history.replaceState(null, '', window.location.pathname); } catch (_) {}
        closeAuthModal();
        showToast('Новый пароль успешно сохранен! Вы вошли в аккаунт.', 'success');
    } catch(error){if(stillCurrent())showToast('Не удалось сменить пароль. Повторите попытку.','warning');}
    finally {
        if(btn&&request===recoveryRequestGeneration){btn.disabled=false;(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(btn, 'Сохранить новый пароль') : btn.textContent='Сохранить новый пароль');}
    }
}

async function handleChangePassword(e) {
    e.preventDefault();
    if(!sb||!currentUser||accountSwitchPending||recoveryIntent||passwordChangePending)return;
    const snap=accountSnapshot();
    const password=document.getElementById('cab-new-pass').value;
    const request={};passwordChangePending=request;const formGeneration=authFormGeneration;
    const valid=()=>passwordChangePending===request&&accountSnapshotCurrent(snap)&&!recoveryIntent&&formGeneration===authFormGeneration;
    try {
        const {data:authData,error:authError}=await sb.auth.getSession();
        if(!valid()||!snap.identity||authError||authData?.session?.user?.id!==snap.uid||accountSessionKey(authData.session)!==snap.identity)return;
        const {error}=await updatePasswordForSession(authData.session,password);
        if(!valid())return;
        if(error)return showToast(error.message,'warning');
        document.getElementById('cab-new-pass').value = '';
        showToast('Пароль успешно обновлен!', 'success');
    } catch {if(valid())showToast('Не удалось сменить пароль. Повторите попытку.','warning');}
    finally{if(passwordChangePending===request)passwordChangePending=null;}
}

// A new account always starts in a fresh page; never keep a second auth token
// or password in browser storage.
async function handleSwitchAccount() {
    if (!sb || !currentUser || accountSwitchPending) return;
    if (typeof classroomState !== 'undefined' && classroomState.examLocked && !classroomState.examFinished) {
        return showToast('Сначала завершите экзамен', 'warning');
    }
    if (!confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t('Перейти в другой аккаунт? Сохраните несохранённую работу перед выходом.') : 'Перейти в другой аккаунт? Сохраните несохранённую работу перед выходом.'))) return;
    accountSwitchPending = true;
    cabinetGeneration++;accountSessionGeneration++;profileLoadGeneration++;clearWorkspaceData();clearRecoveryIntent();clearPrivilegedAccess({teacher:true});
    if(typeof resetStudentSessionUI==='function')resetStudentSessionUI();
    const button = document.getElementById('cab-switch-account-btn');
    if (button) button.disabled = true;
    let confirmed = false;
    try {
        const { error } = await sb.auth.signOut({ scope: 'local' });
        const { data, error: sessionError } = await sb.auth.getSession();
        confirmed = !error && !sessionError && Boolean(data) && !data.session;
    } catch {
        // Even an uncertain logout must leave this page before another login.
    }
    try {
        const url = new URL(window.location.pathname, window.location.origin);
        url.searchParams.set('switch_account', confirmed ? '1' : 'retry');
        window.location.replace(url.href);
    } catch {
        // Fail closed. Do not enable a second login in the same page.
        showToast('Обновите страницу, чтобы проверить выход из аккаунта.', 'warning');
    }
}

async function handleLogout() {
    if(accountSwitchPending||!sb||!currentUser)return;
    if(typeof classroomState!=='undefined'&&classroomState.examLocked&&!classroomState.examFinished)return showToast('Сначала завершите экзамен','warning');
    accountSwitchPending=true;accountSessionGeneration++;profileLoadGeneration++;clearWorkspaceData();clearRecoveryIntent();clearPrivilegedAccess({teacher:true});
    if(typeof resetStudentSessionUI==='function')resetStudentSessionUI();
    try {const {error}=await sb.auth.signOut();const {data,error:sessionError}=await sb.auth.getSession();if(error||sessionError||!data||data.session)throw Error('logout not confirmed');}
    catch {showToast('Выход не подтверждён. Обновите страницу и повторите выход.','warning');return;}
    accountSwitchPending=false;accountIdentity=null;
    if (typeof invalidateAssignmentFileSession === "function") invalidateAssignmentFileSession();
    state.config.apiKey = '';
    document.getElementById('cfg-apikey').value = '';
    memoryAnalysisCache.clear();
    currentUser = null;
    currentProfile = null;
    state.library = [];
    state.currentDocId = null;
    if (typeof classroomState !== 'undefined') {
        classroomState.teacherRooms = [];
        classroomState.activeRoomId = null;
        classroomState.activeRoomMeta = null;
        classroomState.activeSubmissions = [];
    }
    document.getElementById('teacher-submissions-panel')?.classList.add('hidden');
    renderLibrary();
    updateCreditsUI();
    closeCabinetModal();
    showToast('Вы вышли из аккаунта', 'info');
}

async function syncLibraryFromCloud() {
    if(accountSwitchPending||libraryPendingMutations.size)return;
    if (!sb || !currentUser) {
        state.library = [];
        renderLibrary();
        return;
    }
    const snap=accountSnapshot(),uid=snap.uid,revision=libraryRevision,request=++libraryReadGeneration;
    const { data, error } = await sb
        .from('user_documents')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(25);

    // Защита от гонки запросов при быстрой смене аккаунта
    if (!accountSnapshotCurrent(snap)||revision!==libraryRevision||request!==libraryReadGeneration) return;

    if (error) {
        console.warn('Cloud library load error:', error.message);
        showToast('Не удалось обновить медиатеку. Повторите позже.','warning');
    } else {
        const old=state.library,activeId=state.currentDocId,activeToken=libraryRecordToken(libraryRecord(activeId));
        state.library = (data || []).filter(d=>!d.teacher_derived||currentProfile?.role==='Преподаватель').map(d => {
            const item=cloudLibraryItem(d);
            const previous=old.find(x=>x.id===item.id);
            if(libraryDrafts.has(item.id))return reconcileLibraryDraft(item,previous);
            if(cloudRecordMatches(previous,item))return withLibraryRecordToken(item,libraryRecordToken(previous));
            return item;
        });
        if(state.currentDocId===activeId&&activeToken&&libraryRecordToken(libraryRecord(activeId))!==activeToken){
            state.currentDocId=null;invalidateDocumentArtifacts();
        }
        reconcileLibraryDeleteJournals(state.library);
        rememberProtectedItems(state.library);
    }
    renderLibrary();
    if(!error&&accountSnapshotCurrent(snap)){
        try{await libraryMutate(snap,[{kind:'generation',operation_id:libraryUUID()}]);}catch(e){/* Writes remain fail closed until a generation is available. */}
    }
}

persistLibrary = function(snap=accountSnapshot(),items=state.library,{writeback=false,notify=false,recordToken=null}={}) {
    if(!sb||!accountSnapshotCurrent(snap))return Promise.resolve({cancelled:true});
    const privilege=privilegedAccessGeneration,teacherEpoch=teacherLibraryGeneration;
    const protectedItem=item=>item.teacherDerived||protectedLibraryIds.has(item.id);
    const allowed=item=>!protectedItem(item)||(currentProfile?.role==='Преподаватель'&&privilege===privilegedAccessGeneration);
    const visible=item=>!protectedItem(item)||(currentProfile?.role==='Преподаватель'&&teacherEpoch===teacherLibraryGeneration);
    const candidates=[];
    for(const item of items.filter(allowed).slice(0,25)){
        const current=libraryRecord(item.id),confirmed=state.library.find(x=>x.id===item.id);
        const token=recordToken||libraryRecordToken(current)||libraryRecordToken(item);
        if(libraryDeletionIntents.has(token)||libraryClearBlocks(current||item,token)||writeback&&(!current||libraryRecordToken(current)!==token))continue;
        let draft=libraryDrafts.get(item.id);
        const payload=withLibraryRecordToken({...item,incarnation:current?.incarnation||item.incarnation||libraryUUID(),teacherDerived:!!protectedItem(item)},token);
        if(!draft){
            // Confirmed records need retryable revisions too; absence of a server version is not permission to insert.
            if(confirmed&&!libraryVersion(confirmed)){showToast('Обновите медиатеку перед сохранением этой записи.','warning');continue;}
            draft={item:payload,status:'pending',revision:0,base:confirmed||null,pendingOp:null};
            libraryDrafts.set(item.id,draft);
        }else{
            draft.item=payload;draft.revision++;
            if(writeback&&draft.status==='failed')continue;
            if(!writeback)draft.status='pending';
        }
        candidates.push({item:payload,token,draft,revision:draft.revision});
    }
    renderLibrary();
    return queueLibraryMutation(snap,async()=>{
        let ok=true;
        for(const c of candidates){
            const {item,token,draft,revision}=c;
            if(!accountSnapshotCurrent(snap))return {cancelled:true};
            if(!allowed(item)){
                if(libraryDrafts.get(item.id)===draft&&!draft.pendingOp&&!draft.base)libraryDrafts.delete(item.id);
                else if(libraryDrafts.get(item.id)===draft)draft.status='failed';
                continue;
            }
            if(libraryClearBlocks(item,token)){if(libraryDrafts.get(item.id)===draft)draft.status='failed';continue;}
            if(libraryDrafts.get(item.id)!==draft||writeback&&(libraryDeletionIntents.has(token)||draft.revision!==revision))continue;
            if(writeback&&draft.status==='failed'&&!draft.base)continue;
            try{
                // Replay the exact previous request before sending any newer edit.
                // The server receipt prevents re-creating a successfully deleted record.
                const replay=draft.pendingOp;
                let op=replay||libraryOperation(draft.base?'update':'create',item,{
                    ...(draft.base?{expected_revision:draft.base.serverRevision}:{generation:await libraryCreateGeneration(snap)}),payload:libraryPayload(item)
                });
                for(let step=0;step<2;step++){
                    if(!accountSnapshotCurrent(snap)||!allowed(item)||libraryDrafts.get(item.id)!==draft||libraryClearBlocks(item,token)){if(accountSnapshotCurrent(snap)&&libraryDrafts.get(item.id)===draft)draft.status='failed';break;}
                    draft.pendingOp=op;
                    draft.lastAttempt=withLibraryRecordToken(cloudLibraryItem({...op.payload,id:op.id,incarnation:op.incarnation}),token);
                    const [result]=await libraryMutate(snap,[op]);
                    if(!accountSnapshotCurrent(snap))return {cancelled:true};
                    if(result.status!=='ok'){
                        ok=false;
                        if(libraryDrafts.get(item.id)===draft&&visible(item)){
                            state.library=state.library.filter(x=>x.id!==item.id);
                            forkLibraryDraft(item.id,draft);libraryRoleRefresh=snap;
                        }
                        break;
                    }
                    const committed=withLibraryRecordToken(cloudLibraryItem(result.row),token);
                    rememberProtectedItems([committed]);
                    draft.pendingOp=null;draft.base=committed;
                    if(visible(committed))commitLibraryRecords([committed]);
                    if(!visible(committed)||libraryDrafts.get(item.id)!==draft)break;
                    if(!sameLibraryPayload(item,committed)&&replay&&step===0&&allowed(item)&&!libraryDeletionIntents.has(token)&&!libraryClearBlocks(item,token)&&draft.revision===revision){
                        op=libraryOperation('update',committed,{expected_revision:committed.serverRevision,payload:libraryPayload(item)});
                        continue;
                    }
                    if(draft.revision===revision&&sameLibraryPayload(draft.item,committed))libraryDrafts.delete(item.id);
                    else {draft.status='failed';draft.item=withLibraryRecordToken({...draft.item,createdAt:committed.createdAt,serverRevision:committed.serverRevision},token);}
                    if(notify){
                        if(libraryDrafts.has(item.id))showToast('Предыдущая версия сохранена. Новые изменения ожидают сохранения.','info');
                        else showToast(`Сохранено в Медиатеку аккаунта: «${item.name}»`,'success');
                    }
                    break;
                }
            }catch(error){
                ok=false;
                if(accountSnapshotCurrent(snap)&&libraryDrafts.get(item.id)===draft){
                    draft.status='failed';showToast('Не удалось подтвердить сохранение медиатеки. Повторите сохранение.','warning');
                }
            }
        }
        if(accountSnapshotCurrent(snap))renderLibrary();
        return {ok};
    });
};
function retryLibrarySave(e,id){
    e.stopPropagation();
    const draft=libraryDrafts.get(id);
    if(draft&&libraryClearBlocks(draft.item,libraryRecordToken(draft.item))){showToast('Сначала подтвердите предыдущую очистку медиатеки.','warning');return;}
    if(draft?.status==='failed'&&!pendingLibraryDelete(draft.item))return persistLibrary(accountSnapshot(),[draft.item],{notify:true});
}
deleteLibraryItem = function(e,id){
    e.stopPropagation();
    if(!sb||!currentUser||accountSwitchPending)return;
    const snap=accountSnapshot(),privilege=privilegedAccessGeneration;
    const item=libraryRecord(id);
    if(!item?.incarnation)return;
    const token=libraryRecordToken(item),protectedItem=item.teacherDerived===true||protectedLibraryIds.has(id);
    libraryDeletionIntents.add(token);
    if(state.currentDocId===id)invalidateDocumentArtifacts();
    beginLibraryIntent();
    return queueLibraryMutation(snap,async()=>{
        if(protectedItem&&(currentProfile?.role!=='Преподаватель'||privilege!==privilegedAccessGeneration)){libraryDeletionIntents.delete(token);return {cancelled:true};}
        const latest=libraryRecord(id);
        if(libraryRecordToken(latest)!==token)return {cancelled:true};
        const draft=libraryDrafts.get(id),base=draft?.base||state.library.find(x=>x.id===id&&x.incarnation===item.incarnation);
        const pending=pendingLibraryDelete(item);
        const op=pending?.token===token?pending.op:libraryOperation('delete',item,{
            expected_revision:base?.serverRevision||1,include_teacher:protectedItem,
            ...(draft?.pendingOp?{after_operation_id:draft.pendingOp.operation_id}:{})
        });
        libraryDeleteOps.set(item.incarnation,{token,op});
        try{
            const [result]=await libraryMutate(snap,[op]);
            if(!accountSnapshotCurrent(snap))return;
            libraryDeleteOps.delete(item.incarnation);
            if(draft&&!draft.base&&result.status==='conflict'&&result.cancellation_confirmed!==true){
                libraryDeletionIntents.delete(token);
                draft.status='failed';
                showToast('Отмена черновика не подтверждена. Повторите удаление.','warning');
                renderLibrary();return {error:Error('Отмена не подтверждена')};
            }
            if(libraryRecordToken(libraryRecord(id))===token){
                libraryDrafts.delete(id);state.library=state.library.filter(x=>x.id!==id||x.incarnation!==item.incarnation);
                if(state.currentDocId===id){state.currentDocId=null;invalidateDocumentArtifacts();}
            }
            if(result.status==='conflict'){
                showToast('Документ уже изменился. Новая серверная версия не удалена.','warning');
                libraryRoleRefresh=snap;
            }
            libraryRevision++;renderLibrary();
        }catch(error){if(accountSnapshotCurrent(snap))showToast('Не удалось подтвердить удаление. Повторите удаление.','warning');return {error};}
    });
};
