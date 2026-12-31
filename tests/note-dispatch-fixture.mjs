export async function installNoteBridge(page,{withProject=true,profileKind,projectName,relayTasks=false,multiTurn=false,parallel=false,agentCount=4,agentProfiles,decisionPlan,corrections,withBrief}) {
  // Run the desktop frontend's real command bridge and repository in this isolated browser.
  await page.addInitScript(({withProject,profileKind,projectName,relayTasks,multiTurn,parallel,agentCount,agentProfiles,decisionPlan,corrections,withBrief})=>{
    let ready;
    async function backend(){
      const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
      const {createRuntimeDataSource}=await import('/src/data/runtimeDataSource.ts');
      const agentBinding=(connectionId,projectPath)=>({tool:'codex',connectionId,projectPath,capabilities:{dispatch:true}});
      window.workspaceChoices=[];
      window.workspacePreparations=[];
      if (profileKind) {
        const saved={id:'saved-config',agentId:'codex',displayName:'Codex',
          ...agentBinding('saved-validation','/isolated/validation')};
        if (profileKind==='application') saved.scope='application';
        const records=[saved];
        if (profileKind==='conflicting') records.push({...saved,id:'second-config',model:'other-model',
          ...agentBinding('second-validation','/isolated/another')});
        localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(records));
      }
      const referenceFiles=new Map();
      window.storeNotePicture=async(project,file)=>{
        const stem=file.name.replace(/\.[^.]+$/,'');
        const id='copied-'+(/^[\w-]+$/u.test(stem)?stem:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',file.bytes)),n=>n.toString(16).padStart(2,'0')).join(''));
        if(!file.contentAddressed) throw Error('缺少稳定附件标识');
        referenceFiles.set(project+':'+id,file);
        // The real desktop store survives a renderer reload. Keep the scoped
        // test handle available for the attachment path lookup as well.
        if(withBrief)sessionStorage.setItem('fixture-file:'+project+':'+id,JSON.stringify({name:file.name,type:file.type,sha256:file.sha256}));
        return {id,name:file.name,type:file.type,size:file.bytes.byteLength};
      };
      const base = new LocalWorkdeckDataSource(profileKind ? {
        storeProjectFile:async(projectId,file)=>{
          const id=crypto.randomUUID();
          referenceFiles.set(projectId+':'+id,file);
          return {id,name:file.name,type:file.type,size:file.bytes.byteLength};
        },
        managedWorkspace:async projectId=>'/isolated/managed/'+projectId,
        prepareProjectWorkspace:async(workspacePath,existing,projectId,agentId)=>{
          window.workspacePreparations.push({workspacePath,projectId,agentId});
          return {workspacePath,issues:[],bindings:agentId ? {[agentId]:agentBinding('new-project-connection',workspacePath)} : {}};
        }
      } : undefined);
      window.noteDispatchCalls=[];
      // Native runs and user-facing turns are intentionally tracked separately.
      // A delivery reuses the first record, never a synthetic merge session.
      const records=window.nativeRuns=[];
      const visible=[];
      window.masterRuns=[];
      function show(run,prompt=run.prompt) {
        visible.push(run);
        const {agentId,taskId,workItemId,projectId,parallelGroupId,connectionId,runId,dispatchId,sessionId}=run;
        window.noteDispatchCalls.push({...run,events:undefined,prompt,agentId,taskId,workItemId,projectId,
          parallelGroupId,connectionId,runId,dispatchId,sessionId});
      }
      function emit(record,patch){
        const sequence=record.events.length+1;
        const event={id:record.runId+'-'+sequence,sequence,sessionId:record.sessionId,runId:record.runId,
          at:new Date().toISOString(),masterTurn:record.activeMasterTurn??record.masterTurn,...patch};
        record.events.push(event);
        if(event.status)record.status=event.status;
        if(event.stoppedConfirmed!==undefined)record.stoppedConfirmed=event.stoppedConfirmed;
        window.noteDispatchEmit(event);
      }
      if(parallel)window.reportStep=async(index,step)=>{
        emit(visible[index],{status:'running',step});
        await window.noteDispatchRuntime.flushRuntime();
      };
      if(parallel)window.requestPermission=async index=>{
        const run=visible[index];
        emit(run,{status:'waiting_permission',request:{kind:'permission',id:'p',token:'token-'+index,
          permissionSource:agentProfiles?.find(([id])=>id===run.agentId)?.[2]??run.agentId,prompt:'读取座位清单',permissionOptions:[
            {id:'once',label:'允许本次',description:'只读取本次指定的文件。',scope:'once'},
            {id:'cancel',label:'取消请求',scope:'cancel'}]}});
        await window.noteDispatchRuntime.flushRuntime();
      };
      function exhaust(run){
        emit(run,{status:'failed',...(run.masterTurn&&{turnInterrupted:true}),error:'可用额度不足',incident:{kind:'failure',code:'quota',id:'limit-'+run.runId,
          status:'open',title:'可用额度不足',message:'当前账户的额度不足',detectedAt:new Date().toISOString()}});
      }
      if(parallel)window.exhaustQuota=async index=>{
        exhaust(visible[index]);
        await window.noteDispatchRuntime.flushRuntime();
      };
      if(parallel)window.completePart=async(index,text)=>{
        const run=visible[index];
        emit(run,{status:'waiting_reply',turnCompleted:true,reply:{id:crypto.randomUUID(),text}});
        await window.noteDispatchRuntime.flushRuntime();
      };
      if(parallel)window.interruptExecution=async index=>{
        emit(visible[index],{status:'paused',stoppedConfirmed:true,executionInterrupted:true});
        await window.noteDispatchRuntime.flushRuntime();
      };
      if(parallel)window.interruptReview=async index=>{
        emit(visible[index],{status:'paused',stoppedConfirmed:true,reviewWaitInterrupted:true});
        await window.noteDispatchRuntime.flushRuntime();
      };
      window.agentDecisionRequests=[];
      const answer=(run,prompt)=>{
        const lines=prompt.split('\n');
        const expected=JSON.parse(lines.at(-1));
        const request={prompt,sourceSessionId:run.sessionId,runId:run.runId,agentId:run.agentId,turn:expected.turn};
        window.agentDecisionRequests.push(request);
        let result;
        if('assignments' in expected){
          const {goal,roster}=JSON.parse(lines.find(line=>line.startsWith('{"goal"')&&line.includes('"roster"')));
          const manual=roster.flatMap(row=>row.assigned?[{agent:row.key,instruction:row.assigned,quote:goal.slice(0,48)}]:[]);
          const jobs=manual.length?manual:decisionPlan?.assignments??[];
          result={turn:expected.turn,objective:goal.slice(0,300),method:'逐项比对原始来源',actions:'分头核实，主责整合',
            overlap:'相同报价按来源和时间复核',criteria:decisionPlan?.criteria??['核对成本与依据'],
            assignments:jobs.map(row=>({...row,boundary:'只核实分配的事项，保留独立版本'}))};
        }else{
          const input=JSON.parse(lines.find(line=>line.startsWith('{"待评"')));
          if(window.exhaustNextReview){
            window.exhaustNextReview=false;
            setTimeout(()=>exhaust(run),10);
            return;
          }
          const failures=lines.find(line=>line.startsWith('{"未完成"'));
          const redispatch=failures?JSON.parse(failures).未完成.flatMap(row=>
            row.reason==='额度不足' && row.agents.includes('A2')?[{source:row.source,agent:'A2',instruction:'补充核实交通凭据'}]:[]):[];
          result={turn:expected.turn,overall:'核对费用、容量和重复项后统一交付',assessments:input.待评.map(({source,round,reply})=>{
            const fix=corrections?.find(row=>row.source===source && (row.round??1)===round);
            return {source,verdict:fix?.keep?'partial':fix?'reject':'full',
              reason:fix?.reason||(fix?'报价超出预算':'证据通过核对'),keep:fix?.keep||[],correction:fix?.instruction||''};
          }),...(failures && {redispatch})};
        }
        setTimeout(()=>emit(run,{status:'waiting_reply',turnCompleted:true,reply:{id:crypto.randomUUID(),text:JSON.stringify(result)}}),10);
      };
      const reader=withBrief?await import('/src/data/workbenchTaskBrief.ts'):undefined;
      const runtime=createRuntimeDataSource(base,{
        ...(reader&&{readRelayBrief:(snapshot,id,item)=>reader.readTaskRelayBrief(snapshot,
          JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')||'{"notes":[]}'),id,item)}),
        relayTasks,
        ...(agentProfiles && {dispatchProfiles:()=>window.liveProfiles.filter(p=>p.capabilities.dispatch)
          .map(p=>({...p,id:p.agentId}))}),
        subscribe:callback=>{window.noteDispatchEmit=callback;return ()=>{};},listRuns:()=>records,scan:async()=>({sessions:[]}),control:async(id,action,payload)=>{
          if(!parallel)return multiTurn?{stoppedConfirmed:action==='stop'}:{};
          const run=records.find(r=>r.runId===id);
          if(payload?.origin==='master-turn'){
            if(!run || run.sessionId!==payload.sourceSessionId || run.parallelGroupId!==payload.groupId ||
               run.taskId!==payload.taskId || (run.activeMasterTurn??run.masterTurn)!==payload.previousTurn)throw Error('主会话轮次错误');
            run.activeMasterTurn=payload.turn;
            run.masterDelivery=!!payload.delivery;
            emit(run,{status:'running',stoppedConfirmed:false,message:{role:'system',id:crypto.randomUUID(),text:'在原主会话继续'}});
            if(payload.delivery)show(run,payload.prompt);
            else answer(run,payload.prompt);
            return run;
          }
          const status=({archive:'done',cancel:'cancelled',stop:'paused'})[action] || 'running';
          if(action==='stop' && payload?.confirmReplyId){
            if(run.status!=='waiting_reply' || run.sessionId!==payload.sourceSessionId || run.taskId!==payload.taskId ||
                run.projectId!==payload.projectId || run.events.findLast(event=>event.reply)?.reply.id!==payload.confirmReplyId)
              throw Error('回复已变化');
            emit(run,{status,stoppedConfirmed:true,reviewWaitInterrupted:true});
          }else if(payload?.requestId){
            window.answeredPermission={id,action,payload};
            emit(run,{status,requestResolved:payload.requestId});
          }else emit(run,{status,stoppedConfirmed:status!=='running'});
          return {stoppedConfirmed:run.stoppedConfirmed};
        },
        prepareAttachments:async({projectId,ids,imageIds=[]})=>ids.map(id=>{
          const file=referenceFiles.get(projectId+':'+id)??(withBrief&&JSON.parse(sessionStorage.getItem('fixture-file:'+projectId+':'+id)));
          if(!file) throw Error('缺少当前项目附件');
          return {id,name:file.name,path:'/isolated/attachments/'+file.name,...(file.sha256 && {sha256:file.sha256}),...(imageIds.includes(id) && {sha256:'a'.repeat(64),imageUrl:'data:image/png;base64,'+window.testNotePng})};
        }),
        run:async (input,images)=>{
          window.receivedPictureIds=images?.map(f=>f.id);
          if(!parallel || window.rejectNextDispatch)window.noteDispatchCalls.push(input);
          if(window.rejectNextDispatch){
            const reason=window.rejectNextDispatch;
            window.rejectNextDispatch=false;
            records.push({...input,runId:'stopped-run',acceptance:'rejected',stoppedConfirmed:true,status:'failed',events:[]});
            throw Error(typeof reason==='string' ? reason : '连接暂时不可用');
          }
          if(parallel){
            const record={...input,runId:crypto.randomUUID(),sessionId:crypto.randomUUID(),acceptance:'acknowledged',
              acceptedAt:new Date().toISOString(),events:[]};
            records.push(record);
            emit(record,{status:'running'});
            if(input.masterTurn){
              window.masterRuns.push(record);
              answer(record,input.prompt);
            }else show(record);
            return record;
          }
          const taskIndex = window.noteDispatchCalls.findIndex(call => call.taskId === input.taskId);
          const suffix = taskIndex ? '-' + taskIndex : '';
          const index=window.noteDispatchCalls.length-1;
          return {runId:'isolated-run'+(multiTurn&&index?'-'+index:suffix),sessionId:(multiTurn&&input.sourceSessionId)||'isolated-session'+suffix,connectionId:input.connectionId,acceptedAt:new Date().toISOString()};}
      });
      // A Vite reload may bootstrap the same isolated browser context again.
      if (withProject && !(await base.listProjects()).some(entry=>entry.project.name===projectName)) {
        const project=await base.createProject({name:projectName});
        if(!project.ok) throw new Error(project.message);
        await base.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#385973'});
        const bound=await runtime.bindRuntimeConnection('codex',{tool:'codex',connectionId:'isolated',projectPath:'/isolated/notes-ui',capabilities:{dispatch:true}});
        if(!bound.ok) throw new Error(bound.message);
        if(parallel)for(const [id,name,tool=id] of agentProfiles??[['antigravity','Antigravity'],['claude','Claude Code'],['hermes','Hermes']].slice(0,agentCount-1)){
          await base.registerAgent({id,name,short:name,color:'#385973'});
          const binding=await runtime.bindRuntimeConnection(id,{tool,connectionId:'isolated-'+id,projectPath:'/isolated/notes-ui',capabilities:{dispatch:true}});
          if(!binding.ok)throw Error(binding.message);
        }
      }
      if(parallel){
        const find=async id=>(await base.listProjects()).flatMap(p=>Object.values(p.sessions)).find(s=>s.runtime?.runId===id);
        window.quandeckDesktop.onRunEvent=()=>()=>{};
        window.quandeckDesktop.listPendingPermissionRuns=async()=>{
          const rows=[];
          for(const record of records){
            const session=await find(record.runId);
            const pendingPermissions=Object.values(session?.runtime?.requests || {}).filter(r=>r.kind==='permission');
            if (pendingPermissions.length)rows.push({...record,tool:session.runtime.connection.tool,pendingPermissions});
          }
          return rows;
        };
        window.quandeckDesktop.controlRun=async(id,action,payload)=>runtime.controlSession((await find(id)).id,action,payload);
      }
      window.noteDispatchStore=base;window.noteDispatchRuntime=runtime;
      return runtime;
    }
    window.quandeckDesktop={
      onExternalCollect:listener=>{
        window.injectExcerpt=listener;
        return ()=>{if(window.injectExcerpt===listener)delete window.injectExcerpt};
      },
      platform:'darwin',bootstrap:async()=>{await (ready??=backend());return {};},getConnection:async()=>({baseUrl:'http://127.0.0.1:9099',token:''}),
      command:async(name,args)=>(await ready)[name](...args),
      readKnowledgeImage:async(noteId,id)=>{
        if(!['picture-feedback','screenshot-caption'].includes(noteId)||!['pic13','pic14','extra14','pic15'].includes(id)) throw Error('原图归属无效');
        return Uint8Array.from(atob(window.testNotePng),c=>c.charCodeAt(0));
      },
      copyCanvasFile:async(owner,fileId,project)=>{
        if(owner==='picture-feedback'||owner==='screenshot-caption'){
          const notes=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes;
          const ref=notes.find(n=>n.id===owner)?.attachments.find(a=>a.id===fileId);
          if(!ref) throw Error('所属笔记或所选图片不一致');
          const bytes=await window.quandeckDesktop.readKnowledgeImage(owner,fileId);
          if(bytes.byteLength!==ref.size) throw Error('图片内容已经变化');
          return window.storeNotePicture(project,{name:ref.name,type:ref.type,bytes,contentAddressed:true});
        }
        if(owner!=='file-note'||!['budget','appendix'].includes(fileId)) throw Error('所属笔记或所选文件不一致');
        const file=fileId==='budget' ? {name:'budget.csv',type:'text/csv',bytes:new TextEncoder().encode('sum\n')} :
          {name:'appendix.pdf',type:'application/pdf',bytes:new TextEncoder().encode('%PDF-1.4')};
        return window.storeNotePicture(project,{...file,contentAddressed:true});
      },
      saveAttachment:(project,file)=>window.storeNotePicture(project,file),
      chooseDirectory:async()=>{window.workspaceChoices.push(window.chosenWorkspace ?? null);return window.chosenWorkspace ?? null;},
      onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:listener=>window.noteDispatchRuntime.subscribe(listener),
      readKnowledge:async()=>localStorage.getItem('quandeck.personal-knowledge.v1'),
      compareKnowledge:async(old,next)=>{const key='quandeck.personal-knowledge.v1';if(localStorage.getItem(key)!==old)return false;localStorage.setItem(key,next);return true;},
      savePreference:async(key,value)=>localStorage.setItem(key,value)
    };
  },{withProject,profileKind,projectName,relayTasks,multiTurn,parallel,agentCount,agentProfiles,decisionPlan,corrections,withBrief});
}
