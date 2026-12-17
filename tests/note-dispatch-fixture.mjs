export async function installNoteBridge(page,{withProject=true,profileKind,projectName,relayTasks=false,multiTurn=false}) {
  // Run the desktop frontend's real command bridge and repository in this isolated browser.
  await page.addInitScript(({withProject,profileKind,projectName,relayTasks,multiTurn})=>{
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
      const records=[];
      const runtime=createRuntimeDataSource(base,{
        relayTasks,
        subscribe:callback=>{window.noteDispatchEmit=callback;return ()=>{};},listRuns:()=>records,scan:async()=>({sessions:[]}),control:async(_,action)=>multiTurn?{stoppedConfirmed:action==='stop'}:{},
        prepareAttachments:async({projectId,ids,imageIds=[]})=>ids.map(id=>{
          const file=referenceFiles.get(projectId+':'+id);
          if(!file) throw Error('缺少当前项目附件');
          return {id,name:file.name,path:'/isolated/attachments/'+file.name,...(file.sha256 && {sha256:file.sha256}),...(imageIds.includes(id) && {sha256:'a'.repeat(64),imageUrl:'data:image/png;base64,'+window.testNotePng})};
        }),
        run:async (input,images)=>{
          window.receivedPictureIds=images?.map(f=>f.id);
          window.noteDispatchCalls.push(input);
          if(window.rejectNextDispatch){
            const reason=window.rejectNextDispatch;
            window.rejectNextDispatch=false;
            records.push({...input,runId:'stopped-run',acceptance:'rejected',stoppedConfirmed:true,status:'failed',events:[]});
            throw Error(typeof reason==='string' ? reason : '连接暂时不可用');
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
      }
      window.noteDispatchStore=base;window.noteDispatchRuntime=runtime;
      return runtime;
    }
    window.quandeckDesktop={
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
  },{withProject,profileKind,projectName,relayTasks,multiTurn});
}
