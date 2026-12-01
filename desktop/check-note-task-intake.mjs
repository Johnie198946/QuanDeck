// Run a built application against a fresh SQLite profile and the local protocol fixture.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createLocalStore} from './app/local-store.mjs';

const executable=process.argv[2];
if(!executable || !(await stat(executable)).isFile())throw Error('请传入打包后的 QuanDeck 可执行文件路径');
const folder=await mkdtemp(path.join(tmpdir(),'quandeck-installed-intake-'));
const workspace=path.join(folder,'workspace');
const isolatedPeer = new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url);
const executionPeer = new URL('../scripts/runtime/fixtures/protocol-peer.mjs',import.meta.url);
const binary=path.join(folder,'fixture-peer.mjs');
await writeFile(binary,'await import(process.argv.includes("features.shell_tool=false") ? '+JSON.stringify(isolatedPeer.href)+' : '+JSON.stringify(executionPeer.href)+');\n');
const profile={connectionId:'fixture-intake',agentId:'codex',tool:'codex',projectPath:folder,nodePath:process.execPath,binary};
const store=createLocalStore(workspace);
store.write('runtime.connections',[profile]);store.write('quandeck.configured-agents.v1',[profile]);store.close();

let app,ws,exit;
try{
  app=spawn(executable,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'],{
    env:{...process.env,QUANDECK_TEST_DATA:folder},stdio:['ignore','ignore','pipe']});
  exit=once(app,'exit');
  let stderr='';
  app.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-8000);});
  const deadline=Date.now()+45000;
  async function poll(fn,label){
    while(Date.now()<deadline && app.exitCode===null && app.signalCode===null){
      const result=await fn();if(result)return result;
      await delay(120);
    }
    throw Error(label+' · '+stderr);
  }
  const port=await poll(()=>/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/u.exec(stderr)?.[1],'打开测试客户端');
  const target=await poll(async()=>{const response=await fetch('http://127.0.0.1:'+port+'/json/list');
    return (await response.json()).find(row=>row.url.startsWith('quandeck://app/'));},'找到客户端页面');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await once(ws,'open');
  let id=0;
  function evaluate(expression){
    const message=++id;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{ws.removeEventListener('message',receive);reject(Error('客户端界面未返回'));},12000);
      function receive(event){
        const data=JSON.parse(event.data);
        if(data.id!==message)return;
        clearTimeout(timer);ws.removeEventListener('message',receive);
        if(data.error||data.result?.exceptionDetails)reject(Error(JSON.stringify(data.error??data.result.exceptionDetails)));
        else resolve(data.result?.result?.value);
      }
      ws.addEventListener('message',receive);
      ws.send(JSON.stringify({id:message,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
    });
  }
  await poll(()=>evaluate('!!window.quandeckDesktop && !!document.querySelector("main")'),'等待正式界面');
  const text='TEST_INTAKE_TRANSPORT\n复核访谈中的时间。';
  const key='note-'+createHash('sha256').update(JSON.stringify(['intake-smoke',0,text])).digest('hex');
  const source='图书馆门口第二家书店';
  const result=await evaluate('('+String(async(text,key,source)=>{
    const host=window.quandeckDesktop;
    window.fixtureIntakeActivity=[];
    host.onTaskIntakeProgress(event=>window.fixtureIntakeActivity.push(event));
    const registration=await host.command('registerAgent',[{id:'codex',name:'Codex',short:'CX',color:'#202421'}]);
    if(!registration.ok)throw Error(registration.message);
    const {projectId}=await host.command('createProject',[{name:'封装客户端 · 笔记分析验证'}]);
    if(!projectId)throw Error('项目未创建');
    const file=await host.saveAttachment('personal-knowledge',{name:'附加访谈.txt',type:'text/plain',bytes:new TextEncoder().encode(source).buffer});
    const old=await host.readKnowledge(),library=old?JSON.parse(old):{schema:1,notes:[],decisions:[]};
    const at=new Date().toISOString();
    library.notes.push({id:'intake-smoke',title:'走访笔记',body:text,revision:1,createdAt:at,updatedAt:at,attachments:[file],expansions:[],history:[]});
    if(!await host.compareKnowledge(old,JSON.stringify(library)))throw Error('未能保存测试笔记');
    const selected=await host.copyCanvasFile('intake-smoke',file.id,projectId);
    const claimed=await host.command('createTaskWithAttachments',[text,[selected],projectId,
      {key,title:'走访笔记',noteSource:{noteId:'intake-smoke',lineIndex:0},analyzeOnArrival:true}]);
    if(!claimed.ok)throw Error(claimed.message);
    return {projectId,taskId:claimed.taskId};
  })+')(...'+JSON.stringify([text,key,source])+')');
  const {taskId,projectId}=result, analysisId='project-analysis-'+createHash('sha256').update(projectId).digest('hex');
  const persisted=await poll(async()=>{
    const library=JSON.parse(await evaluate('window.quandeckDesktop.readKnowledge()'));
    const note=library.notes.find(n=>n.id===analysisId),record=note?.projectTaskIntakes?.[taskId];
    if(record?.status==='failed')throw Error(record.error);
    return record?.status==='ready' && {library,note,record};
  },'等待分析与工作流落盘');
  assert.ok(persisted.record.report.background.includes(text));
  assert.equal(persisted.record.report.conclusion,source);
  assert.equal(persisted.record.report.deliverable,'带来源的执行结论。');
  assert.ok(persisted.record.activity.some(stage=>stage.includes('附件')));
  const events=await evaluate('window.fixtureIntakeActivity.filter(event=>event.taskId==='+JSON.stringify(taskId)+').map(event=>event.text)');
  assert.ok(events.some(text=>text.includes('Agent 正在形成')));
  assert.ok(events.some(text=>text==='拟定步骤 · 核对资料'));
  assert.ok(events.at(-1).includes('保存任务卡片'));
  assert.equal(persisted.note.projectAnalysisChat.at(-1).reply.text,source);
  const reference=persisted.library.taskWorkflowLinks[JSON.stringify([projectId,taskId,null])];
  assert.equal(reference.id,persisted.record.boardId);
  const board=persisted.library.inspirationBoards.active.id===reference.id?persisted.library.inspirationCanvas:
    persisted.library.inspirationBoards.others.find(b=>b.id===reference.id)?.board;
  assert.ok(board.nodes.some(n=>n.methodCall));assert.ok(board.nodes.some(n=>n.resultCard));
  const disk=createLocalStore(workspace);
  try{
    const task=disk.readProject(projectId).tasks[taskId];
    assert.deepEqual(task.sessionIds,[]);assert.equal(task.scheduleDispatch,undefined);
    assert.ok(disk.readProject(projectId).project.notebookMemory.taskIntakes.some(i=>i.taskId===taskId));
  }finally{disk.close();}
  if(process.argv.includes('--execute-fixture')) {
    const receipt=await evaluate('window.quandeckDesktop.command("dispatchProjectTask",'+'['+JSON.stringify(projectId)+','+JSON.stringify(taskId)+',"codex",undefined,true])');
    assert.ok(receipt.ok,receipt.message);
    const verification=createLocalStore(workspace);
    try {
      const snapshot=verification.readProject(projectId);
      const session=snapshot.sessions[receipt.sessionId];
      assert.equal(session?.runtime?.purpose,'execution');
      const prompt=session.runtime.context.prompt;
      for(const required of [text,persisted.record.report.background,persisted.record.report.acceptancePlan,...persisted.record.report.criteria,'台账','黑板','附加访谈.txt'])
        assert.ok(prompt.includes(required),required);
      const attachment=session.runtime.preparedInputs.find(file=>file.path && prompt.includes(file.path));
      assert.ok(attachment,'执行输入包含原件路径');
      assert.ok((await stat(attachment.path)).isFile());
    }finally{verification.close();}
    console.log('PASS · 手动执行已创建测试会话，原文、背景、方案、标准、台账、黑板和附件原件路径已核验。');
  }
  console.log('PASS · 安装包的笔记与附件经 preload IPC 入 SQLite，独立分析回执生成已关联的方法画布、聊天结论及项目记忆，执行仍待手动开始。');
}finally{
  ws?.close();
  if(app?.exitCode===null && app?.signalCode===null){
    app.kill('SIGTERM');
    await Promise.race([exit,delay(4000)]);
    if(app.exitCode===null && app.signalCode===null){app.kill('SIGKILL');await exit;}
  }
  await rm(folder,{recursive:true,force:true,maxRetries:4,retryDelay:100});
}
