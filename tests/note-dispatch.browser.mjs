import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4441';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/note-dispatch';
await mkdir(output,{recursive:true});
const browser = await chromium.launch({headless:true,channel:'chrome'});
const page = await browser.newPage({viewport:{width:1380,height:880},deviceScaleFactor:1});
const action = '比较京都与和歌山的两条路线。';
const next = '列出各自的换乘时间。';
const hidden = '我的随手草稿不应进入本次派发';
const feature = '帮你记需要支持把原文的图片复制出去';
const numberedRequest = '让收藏清单能按颜色筛选。';
const method = '先确认换乘窗口，再比较路线';
const customTag = '只用两行中文作答';
const body = '周末研讨。'+action+'\n\n'+next+'\n\n'+hidden+'。';
const errors = [];
page.on('pageerror',e=>errors.push(e.message));
async function openNote(page, {withProject = true, profileKind, projectName = '关西旅行'} = {}) {
  await page.addInitScript(({body,method,feature,numberedRequest,extraSelection})=>{
    const at='2026-11-25T01:00:00.000Z';
    const note=(id,title,text)=>({id,title,body:text,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]});
    const notes=[note('route','关西路线研讨',body),note('transfers','换乘核对','一段无关的换乘备忘'),note('cost','预算约束','费用'),note('limit','上限检查','限额'),note('clipboard','编辑器反馈',feature),
      note('numbered','编号反馈',Array.from({length:25},(_,i)=>(i+1)+'. 其他反馈 '+(i+1)).concat('26. '+numberedRequest).join('\n'))];
    const ids=['pic13','pic14','extra14','pic15'];
    const pictureNote=note('picture-feedback','图片反馈',['13. 前条需求','![上一条](attachment:pic13)','14. 描述本条的配图','![正面](attachment:pic14)','![背面](attachment:extra14)','15. 下条需求','![下一条](attachment:pic15)'].join('\n'));
    window.testNotePng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
    pictureNote.attachments=ids.map(id=>({id,name:id+'.png',size:atob(window.testNotePng).length,type:'image/png',inline:true}));
    const captionNote=note('screenshot-caption','普通配图说明','无关照片\n![另一事项](attachment:pic13)\n\n# 验收\n![成果](attachment:pic14)\n\n如图对应帮你管的成果，我想继续开发');
    captionNote.attachments=pictureNote.attachments.slice(0,2);
    const report = note('file-note','资料整理','请整理预算表。 [budget.csv](attachment:budget)\n\n其他资料 [appendix.pdf](attachment:appendix)');
    report.attachments=[{id:'budget',name:'budget.csv',type:'text/csv',size:4},{id:'appendix',name:'appendix.pdf',type:'application/pdf',size:8}];
    notes.push(pictureNote,captionNote,report);
    if(extraSelection) notes.push(note('local-example','隔离选段',extraSelection));
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes,inspirationCanvas:{
      nodes:notes.map((n,i)=>({noteId:n.id,x:i*250,y:100})),links:[{id:'route-flow',from:'route',to:'transfers',label:'核对',detail:method,reverseDetail:''},{id:'price-flow',from:'cost',to:'limit',label:'约束',detail:'先核实每人预算，再剔除超支路线',reverseDetail:''}]
    }}));
  },{body,method,feature,numberedRequest,extraSelection:process.env.QUANDECK_UI_NOTE_SELECTION});
  // Run the desktop frontend's real command bridge and repository in this isolated browser.
  await page.addInitScript(({withProject,profileKind,projectName})=>{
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
        const id='copied-'+file.name.replace(/\.[^.]+$/,'');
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
        subscribe:callback=>{window.noteDispatchEmit=callback;return ()=>{};},listRuns:()=>records,scan:async()=>({sessions:[]}),control:async()=>({}),
        prepareAttachments:async({projectId,ids,imageIds=[]})=>ids.map(id=>{
          const file=referenceFiles.get(projectId+':'+id);
          if(!file) throw Error('缺少当前项目附件');
          return {id,name:file.name,path:'/isolated/attachments/'+file.name,...(file.sha256 && {sha256:file.sha256}),...(imageIds.includes(id) && {sha256:'a'.repeat(64),imageUrl:'data:image/png;base64,'+window.testNotePng})};
        }),
        run:async (input,images)=>{
          window.receivedPictureIds=images?.map(f=>f.id);
          window.noteDispatchCalls.push(input);
          if(window.rejectNextDispatch){
            window.rejectNextDispatch=false;
            records.push({...input,runId:'stopped-run',acceptance:'rejected',stoppedConfirmed:true,status:'failed',events:[]});
            throw Error('连接暂时不可用');
          }
          const taskIndex = window.noteDispatchCalls.findIndex(call => call.taskId === input.taskId);
          const suffix = taskIndex ? '-' + taskIndex : '';
          return {runId:'isolated-run'+suffix,sessionId:'isolated-session'+suffix,connectionId:input.connectionId,acceptedAt:new Date().toISOString()};}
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
  },{withProject,profileKind,projectName});
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).click({timeout:6500}).catch(async e=>{throw Error((await page.locator('body').innerText()) + ' ' + errors.join(';') + ' '+e.message);});
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  if (!await editor.getByText(next,{exact:true}).isVisible()) await page.getByRole('button',{name:/关西路线研讨/}).first().click();
  await editor.getByText(next,{exact:true}).waitFor();
  return async () => {
    await editor.getByText(next,{exact:true}).scrollIntoViewIfNeeded();
    const points=await editor.evaluate((el,{action,next})=>{
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      const all=[];
      while(walker.nextNode()) all.push(walker.currentNode);
      return [[action,false],[next,true]].map(([value,end])=>{
        const node=all.find(n=>n.data.includes(value));
        const off=node.data.indexOf(value)+(end?value.length-1:0);
        const r=new Range();r.setStart(node,off);r.setEnd(node,off+1);
        const rect=r.getBoundingClientRect();
        return {x:end?rect.right-1:rect.left+1,y:rect.top+rect.height/2};
      });
    },{action,next});
    await page.mouse.move(points[0].x,points[0].y);
    await page.mouse.down();
    await page.mouse.move(points[1].x,points[1].y,{steps:12});
    await page.mouse.up();
  };
}

async function loseNextAcknowledgement(page, commandName) {
  await page.evaluate(commandName => {
    const host=window.quandeckDesktop;
    const command=host.command;
    host.command=async (name,args) => {
      const result=await command(name,args);
      if (name===commandName && result?.ok) {
        host.command=command;
        throw Error('未收到确认 · '+name);
      }
      return result;
    };
  },commandName);
}

async function openOptions(dialog) {
  const options = dialog.locator('details.qd-note-send-options');
  if (!await options.evaluate(node => node.open)) await options.locator(':scope > summary').click();
}

const receipt = testPage => testPage.locator('.qd-note-send-receipt');

async function checkConflictDispatch() {
  const testPage = await browser.newPage({viewport:{width:1380,height:880}});
  testPage.setDefaultTimeout(8000);
  testPage.on('pageerror', error => errors.push(error.message));
  try {
    await openNote(testPage);
    const editor = testPage.getByRole('textbox',{name:'笔记正文'});
    const quote = '帮你管目前很复杂，帮我简化一下';
    const privateLine = '自己的草稿背景：明天核对成本。';
    const otherVersion = '另一窗口已经保存了报价清单。';
    await editor.fill(privateLine);
    await editor.press('End');
    await editor.press('Enter');
    await testPage.keyboard.insertText(quote);
    const latest = await testPage.evaluate(otherVersion => {
      const key = 'quandeck.personal-knowledge.v1';
      const library = JSON.parse(localStorage.getItem(key));
      const note = library.notes.find(n => n.id === 'route');
      note.revision++;
      note.body = otherVersion;
      note.updatedAt = new Date().toISOString();
      localStorage.setItem(key,JSON.stringify(library));
      return note;
    }, otherVersion);
    // Leaving the editor tries to persist the local draft against the concurrently saved revision.
    await testPage.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'首页',exact:true}).focus();
    await testPage.getByText('核对保存冲突',{exact:true}).waitFor();
    const line = editor.getByText(quote,{exact:true});
    const dialog = testPage.getByRole('dialog',{name:'发送到帮你管'});
    const openPlane = async selected => {
      if (selected) await line.click({clickCount:3});
      else await line.hover();
      await testPage.getByRole('button',{name:selected ? '发送选段到帮你管' : '发送此行到帮你管'}).click();
      await dialog.waitFor().catch(async error => {
        throw Error(error.message+'\n'+await testPage.locator('.qd-note-save-state').innerText());
      });
      await dialog.getByText(/本机草稿/).first().waitFor();
      assert.equal(await dialog.locator('.qd-handoff-source > strong').innerText(),quote);
    };
    const state = () => testPage.evaluate(async () => {
      const notes = JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes;
      const draftKey = Object.keys(localStorage).find(key=>key.startsWith('quandeck.note-draft.v1.route.'));
      return { stored: notes.find(n=>n.id==='route'), draft: draftKey && JSON.parse(localStorage.getItem(draftKey)),
        calls: window.noteDispatchCalls, tasks: Object.values((await window.noteDispatchStore.load()).tasks) };
    });
    await openPlane(true);
    await dialog.screenshot({path:path.join(output,'conflicting-draft.png')});
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    const cancelled = await state();
    assert.deepEqual(cancelled.stored,latest);
    assert.ok(cancelled.draft.body.includes(quote) && cancelled.draft.body.includes(privateLine));
    assert.equal(cancelled.calls.length,0);
    assert.equal(cancelled.tasks.length,0);
    await openPlane(true);
    await dialog.getByRole('button',{name:/发给 Codex/}).click();
    await receipt(testPage).waitFor();
    assert.equal(await dialog.count(),0);
    const sent = await state();
    assert.deepEqual(sent.stored,latest);
    assert.equal(sent.draft.body,cancelled.draft.body);
    assert.equal(sent.tasks.length,1);
    assert.equal(sent.calls.length,1);
    assert.equal(sent.tasks[0].inputs[0].noteSource.noteId,'route');
    assert.equal(sent.tasks[0].inputs[0].noteSource.selection.quote,quote);
    assert.ok(sent.calls[0].prompt.includes(quote));
    for(const excluded of [privateLine,otherVersion]) assert.ok(!sent.calls[0].prompt.includes(excluded));
    // A second confirmation from the line button should resolve the same saved task.
    await openPlane(false);
    await dialog.getByRole('button',{name:/发给 Codex/}).click();
    await receipt(testPage).waitFor();
    const repeated = await state();
    assert.equal(repeated.tasks.length,1);
    assert.equal(repeated.calls.length,1);
    assert.deepEqual(repeated.stored,latest);
    assert.equal(repeated.draft.body,cancelled.draft.body);
    console.log('PASS conflict dispatch: both paper planes open the local quote, cancel keeps both versions, send targets the source note, repeat never starts another run.');
  } finally {
    await testPage.close();
  }
}

async function checkIntakeAndRecall() {
  const testPage=await browser.newPage({viewport:{width:1380,height:880}});
  testPage.setDefaultTimeout(10000);
  testPage.on('pageerror',e=>errors.push(e.message));
  try {
    await openNote(testPage,{profileKind:'application'});
    const quote='把展厅导览改成星球图谱，点击展柜节点展开藏品说明。';
    const material='星球图谱点击展柜节点后展开藏品说明。';
    const source='展览原型观察';
    const existingDraft='独立保存的茶会草稿';
    const nav=testPage.getByRole('navigation',{name:'主导航'});
    const openManagementDraft=async()=>{
      await nav.getByRole('button',{name:'帮你管',exact:true}).click();
      await testPage.getByRole('button',{name:'创建项目',exact:true}).click();
      await testPage.getByRole('group',{name:'项目信息'}).waitFor();
    };
    await openManagementDraft();
    await testPage.getByLabel('项目名称',{exact:true}).fill(existingDraft);
    await testPage.getByRole('button',{name:'保存草稿'}).click();
    await testPage.getByText('草稿已保存',{exact:true}).waitFor();
    await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    await testPage.evaluate(quote=>{
      const key='quandeck.personal-knowledge.v1';
      const at='2026-11-24T02:10:00Z';
      window.addRecallFixture=(id,title,body,result)=>{
        const data=JSON.parse(localStorage.getItem(key));
        const note={id,title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]};
        if (result) note.todos=[{id:'done-'+id,lineIndex:0,text:body,createdAt:at,dueAt:at,completedAt:at,outcome:{at,text:result}}];
        data.notes.push(note);
        localStorage.setItem(key,JSON.stringify(data));
        window.dispatchEvent(new Event('quandeck:personal-knowledge'));
      };
      window.addRecallFixture('museum','展柜交互需求',quote);
      window.addRecallFixture('packing','装箱交接','请把纸箱改成防水箱','交接时给装箱标签盖章。');
      window.addRecallFixture('poster','海报返工','把封面改成留白风格','重印前检查纸张和油墨。');
    },quote);
    const dialog=testPage.getByRole('dialog',{name:'发送到帮你管'});
    const openPlane=async()=>{
      await testPage.getByRole('button',{name:/展柜交互需求/}).first().click();
      const line=testPage.getByRole('textbox',{name:'笔记正文'}).getByText(quote,{exact:true});
      await line.click({clickCount:3});
      await testPage.getByRole('button',{name:'发送选段到帮你管'}).click();
      await dialog.getByRole('button',{name:'新建项目',exact:true}).click();
      await openOptions(dialog);
    };
    const materials=dialog.getByRole('region',{name:'可复用的材料'});
    await openPlane();
    assert.equal(await materials.count(),0,'procedural words do not establish a reusable material');
    await dialog.locator('details.qd-note-send-options').screenshot({path:path.join(output,'irrelevant-materials-hidden.png'),animations:'disabled'});
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    await testPage.evaluate(({source,material})=>window.addRecallFixture('prototype',source,'测试展柜原型',material+'可用键盘返回导览。'),{source,material});
    const projects=()=>testPage.evaluate(()=>window.noteDispatchStore.listProjects());
    const originalProjects=await projects();
    const readReceipt=()=>testPage.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id==='prototype'));
    const originalReceipt=await readReceipt();
    const background=dialog.getByLabel('项目背景（可选）');
    const adopt=async()=>{
      const card=materials.getByRole('listitem');
      await card.getByText(material,{exact:true}).waitFor();
      assert.equal((await card.innerText()).split(material).length,2,'the source quote is shown only once');
      assert.equal(await card.count(),1);
      const citation=await card.locator('small').first().innerText();
      assert.match(citation,/来自《展览原型观察》.*(图谱|展柜|藏品|星球|节点)/);
      assert.doesNotMatch(citation,/点击展/,'the recommendation must not cite a fragment across word boundaries');
      assert.doesNotMatch(await materials.innerText(),/防水箱|留白风格|装箱交接|海报返工/);
      await card.getByRole('button',{name:'引用到项目背景',exact:true}).click();
      assert.ok(await card.getByRole('button',{name:'已引用到项目背景',exact:true}).isDisabled());
      const value=await background.inputValue();
      assert.ok(value.includes('《'+source+'》') && value.includes(material));
      return value;
    };
    await openPlane();
    await adopt();
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    assert.deepEqual(await projects(),originalProjects);
    assert.deepEqual(await readReceipt(),originalReceipt);

    await openPlane();
    assert.equal(await background.inputValue(),'');
    const projectName='展柜导览试验';
    const goal='让访客可用键盘打开藏品说明。';
    await dialog.getByLabel('新项目名称').fill(projectName);
    await dialog.getByLabel('项目目标').fill(goal);
    await background.fill('已有展柜布局。');
    await adopt();
    await materials.screenshot({path:path.join(output,'material-source-and-reason.png')});
    assert.equal(await dialog.getByLabel('截止日期').count(),0);
    assert.equal(await dialog.getByRole('button',{name:'完整创建项目'}).count(),0);
    assert.equal(await dialog.getByLabel('负责人').count(),0);
    await dialog.getByLabel('附件 / 参考文件').setInputFiles({name:'展柜清单.txt',mimeType:'text/plain',buffer:Buffer.from('藏品三件')});
    await dialog.getByLabel('交给谁').selectOption('');
    await dialog.getByRole('button',{name:'仅保存任务',exact:true}).click();
    await receipt(testPage).waitFor();
    const final=await projects();
    assert.equal(final.length,2);
    const tasks=Object.values(final.find(item=>item.project.name===projectName).tasks);
    assert.equal(tasks.length,1);
    assert.equal(tasks[0].inputs[0].noteSource.selection.quote,quote);
    assert.deepEqual(await readReceipt(),originalReceipt);
    await openManagementDraft();
    assert.equal(await testPage.getByLabel('项目名称',{exact:true}).inputValue(),existingDraft);
    console.log('PASS: irrelevant materials hidden, traceable quote explicitly adopted, cancellation preserves sources, both project forms share fields, files and isolated drafts, one project and one note task.');
  } finally {await testPage.close();}
}

async function checkResultContinuation({single = false} = {}) {
  const tab = await browser.newPage({viewport:{width:1024,height:850}});
  tab.on('pageerror',error=>errors.push(error.message));
  const requirement = '根据这版原型，实现可用键盘操作的路线选择页面。';
  try {
    const drag = await openNote(tab);
    const openPlane = async () => {
      await drag();
      await tab.getByRole('button',{name:'发送选段到帮你管'}).click();
    };
    const dialog = tab.getByRole('dialog',{name:'发送到帮你管'});
    const send = dialog.getByRole('button',{name:'发给 Codex'});
    await openPlane();
    await send.click();
    await receipt(tab).waitFor();
    const [pin, additionalPin] = await tab.evaluate(async()=>{
      window.noteDispatchEmit({id:'source-final',sequence:1,sessionId:'isolated-session',runId:'isolated-run',at:new Date().toISOString(),
        status:'done',turnCompleted:true,reply:{id:'source-result',text:'白色路线原型，桌面和移动端使用同一套按钮。'}});
      await window.noteDispatchRuntime.flushRuntime();
      const snap = await window.noteDispatchStore.load(), result = snap.collaboration.artifacts[0];
      const otherTask=await window.noteDispatchRuntime.createTaskWithAttachments('换乘说明',[],snap.project.id);
      if (!otherTask.ok) throw Error(otherTask.message);
      const saved=await window.noteDispatchStore.saveTaskOutput({projectId:snap.project.id,taskId:otherTask.taskId,
        title:'车站换乘指南',body:'绿色线路从东出口换乘。'});
      if (!saved.ok) throw Error(saved.message);
      const updated=await window.noteDispatchStore.load();
      const second=updated.collaboration.artifacts.find(row=>row.key===otherTask.taskId);
      if (!second) throw Error('缺少第二项测试成果');
      await window.noteDispatchStore.createProject({name:'隔离的空项目'});
      await window.noteDispatchStore.switchProject(snap.project.id);
      const files=new Map();
      for (const [source,name,text] of [[result,'route-prototype.html','白色路线'],[second,'transfer-guide.html','绿色换乘']]) {
        const bytes=new TextEncoder().encode('<main>'+text+'</main>');
        const hash=await crypto.subtle.digest('SHA-256',bytes);
        const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
        files.set(source.id,{bytes,source,file:{name,size:bytes.length,sha256}});
      }
      window.quandeckDesktop.previewResultFiles=async (project,id,hash)=>{
        const entry=files.get(id);
        if(project!==snap.project.id || hash!==entry?.source.hash) throw Error('版本已变');
        if(window.failPreview===id) throw Error("Error invoking remote method 'result-files-preview': Error: 原型文件暂时无法读取");
        if(window.pausePreview===id) await new Promise(r=>{window.finishPreview=r;});
        return {fingerprint:'preview-'+id,files:[entry.file]};
      };
      window.quandeckDesktop.freezeResultFiles=async(project,id,hash,fingerprint)=>{
        const entry=files.get(id);
        if(project!==snap.project.id || hash!==entry?.source.hash || fingerprint!=='preview-'+id || window.failFreeze===id)
          throw Error('文件已变化，请重新核对');
        const copied=await window.storeNotePicture(project,{...entry.file,type:'text/html',bytes:entry.bytes,contentAddressed:true});
        return [{...copied,sha256:entry.file.sha256}];
      };
      return [result.id,second.id];
    });
    const receiptButton=tab.getByRole('button',{name:/查看.*条任务回执/}).first();
    await receiptButton.click();
    const priorReceipt=tab.getByRole('dialog',{name:'笔记任务回执'});
    assert.equal(await priorReceipt.getByRole('button',{name:'引用这版发新任务'}).count(),0);
    await priorReceipt.getByRole('button',{name:'关闭回执'}).click();
    await openPlane();
    await dialog.getByLabel('引用已有成果').check();
    const picker = dialog.getByRole('group',{name:'来源成果与版本'});
    const option = id => picker.locator('input[type=checkbox][value="'+id+'"]');
    await option(pin).check();
    const previewToggle = dialog.locator('.qd-continuation-source > summary').first();
    await previewToggle.waitFor();
    assert.equal(await dialog.getByText('route-prototype.html',{exact:true}).isVisible(),false);
    await previewToggle.click();
    await dialog.getByText('route-prototype.html',{exact:true}).waitFor();
    assert.equal(await option(pin).isChecked(),true);
    assert.equal(await option(additionalPin).isChecked(),false);
    assert.equal(await dialog.getByLabel('这次的开发要求').inputValue(),action+'\n\n'+next);
    assert.equal(await send.isEnabled(),true);
    if (single) {
      await option(additionalPin).check();
      await option(additionalPin).uncheck();
      await dialog.getByLabel('这次的开发要求').fill(requirement);
      await send.click();
      await tab.waitForFunction(()=>window.noteDispatchCalls.length===2);
      const {prompt}=await tab.evaluate(()=>window.noteDispatchCalls[1]);
      assert.ok(prompt.includes(requirement) && prompt.includes(pin) && prompt.includes('route-prototype.html'));
      // Project-wide history includes other result descriptions. A deselected result must not supply a pinned file.
      assert.ok(!prompt.includes('transfer-guide.html'));
      const pins=await tab.evaluate(async () => {
        const snapshot=await window.noteDispatchStore.load();
        const task=snapshot.tasks[window.noteDispatchCalls[1].taskId];
        const reference=task.inputs.find(input=>input.continuation).continuation;
        return reference.sources?.map(source=>source.artifactId) ?? [reference.artifactId];
      });
      assert.deepEqual(pins,[pin]);
      console.log('PASS continuing a single receipt after deselecting the other version delivers only the selected source.');
      return;
    }
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    await openPlane();
    await dialog.getByLabel('引用已有成果').check();
    await tab.evaluate(id=>{window.pausePreview=id;},pin);
    await option(pin).check();
    await dialog.getByText('正在核对成果文件…').waitFor();
    const destination=dialog.getByLabel('目标项目');
    const sourceProject=await destination.inputValue();
    await destination.selectOption({label:'隔离的空项目'});
    await option(pin).waitFor({state:'detached'});
    assert.equal(await option(additionalPin).count(),0,'foreign project files cannot be selected');
    assert.equal(await picker.locator('input:checked').count(),0,'switching project clears every previous selection');
    await tab.evaluate(()=>{window.pausePreview=false;window.finishPreview();});
    assert.equal(await dialog.getByText('route-prototype.html').count(),0);
    await destination.selectOption(sourceProject);
    assert.equal(await picker.locator('input:checked').count(),0);
    assert.equal(await send.isDisabled(),true);
    await option(pin).check();
    await previewToggle.click();
    await dialog.getByText('route-prototype.html',{exact:true}).waitFor();
    assert.equal(await dialog.getByText('本次附带的项目黑板').count(),0);
    const previewMemory=await tab.evaluate(async artifactId=>{
      const {listResultContinuations}=await import('/src/data/resultContinuation.ts');
      const source=listResultContinuations(await window.noteDispatchStore.load()).find(choice=>choice.pin.artifactId===artifactId);
      return [source.blackboard,source.ledger];
    },pin);
    assert.ok(previewMemory.every(Boolean));
    await tab.evaluate(id=>{window.failPreview=id;},additionalPin);
    await option(additionalPin).focus();
    await tab.keyboard.press('Space');
    await dialog.getByText('原型文件暂时无法读取',{exact:false}).waitFor();
    assert.equal(await send.isDisabled(),true,'one unreadable source blocks the combined task');
    assert.match(await send.getAttribute('aria-describedby'),/qd-note-send-reason/);
    assert.match(await dialog.locator('#qd-note-send-reason').innerText(),/重新核对文件/);
    assert.equal(await dialog.getByText(/Error invoking remote method/).count(),0);
    assert.equal(await option(pin).isChecked(),true);
    await option(additionalPin).uncheck();
    assert.equal(await option(pin).isChecked(),true);
    await option(additionalPin).check();
    await dialog.getByText('原型文件暂时无法读取',{exact:false}).waitFor();
    await tab.evaluate(()=>{window.failPreview=false;});
    await dialog.getByRole('button',{name:'重新核对文件'}).click();
    await dialog.getByLabel('这次的开发要求').fill('修改现有产品源码，按照选中的原型更新页面。');
    assert.equal(await dialog.getByRole('checkbox',{name:'本次要修改已有产品源码'}).count(),0);
    await dialog.getByLabel('这次的开发要求').fill(requirement);
    const directory=dialog.getByRole('group',{name:'工作文件夹'});
    await directory.waitFor({state:'hidden'});
    await dialog.locator('.qd-note-send-options > summary').click();
    assert.equal(await dialog.getByRole('checkbox',{name:'本次要修改已有产品源码'}).count(),0);
    await directory.getByText('/isolated/notes-ui').waitFor();
    await dialog.locator('.qd-note-send-options > summary').click();
    for (const width of [320,768,1024,1440]) {
      await tab.setViewportSize({width,height:830});
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1), 'continuation fits '+width);
    }
    await dialog.screenshot({path:path.join(output,'continue-from-result.png')});

    await tab.setViewportSize({width:1024,height:600});
    await send.scrollIntoViewIfNeeded();
    assert.ok(await send.evaluate(button=>{
      const rect=button.getBoundingClientRect();
      return rect.bottom<=innerHeight && button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
    }), 'sender reachable on a short window');
    await tab.setViewportSize({width:1280,height:1080});
    await dialog.evaluate(el=>el.scrollTop=0);
    await dialog.screenshot({path:path.join(output,'continue-from-result-send.png')});
    await tab.evaluate(id=>{window.failFreeze=id;},additionalPin);
    await send.click();
    await dialog.getByRole('alert').filter({hasText:'文件已变化'}).waitFor();
    assert.equal(await tab.evaluate(()=>window.noteDispatchCalls.length),1);
    assert.equal(await tab.evaluate(async()=>Object.keys((await window.noteDispatchStore.load()).tasks).length),2,'no partial task when freezing the second version fails');
    await tab.evaluate(()=>{window.failFreeze=false;});
    await send.click();
    await dialog.waitFor({state:'hidden',timeout:5500}).catch(async error=>{
      throw Error((await dialog.innerText())+'\n'+error.message);
    });
    const calls=await tab.evaluate(()=>window.noteDispatchCalls);
    assert.equal(calls.length,2);
    assert.ok(calls[1].prompt.includes(requirement));
    assert.ok(calls[1].prompt.includes('白色路线原型'));
    assert.ok(calls[1].prompt.includes('route-prototype.html'));
    for (const token of ['绿色线路从东出口换乘','transfer-guide.html',pin,additionalPin])
      assert.ok(calls[1].prompt.includes(token),'dispatched task missing '+token);
    const stored=await tab.evaluate(async taskId=>{
      const snap=await window.noteDispatchStore.load();
      const input=snap.tasks[taskId].inputs.find(row=>row.continuation);
      const context=snap.collaboration.contextPackages.find(row=>row.continuationReferences?.length===2);
      return {taskCount:Object.keys(snap.tasks).length, sources:input?.continuation.sources, pins:context?.continuationReferences};
    },calls[1].taskId);
    assert.equal(stored.taskCount,3,'two sources create exactly one new task');
    for (const entries of [stored.sources,stored.pins])
      assert.deepEqual(entries?.map(item=>item.artifactId).sort(),[pin,additionalPin].sort(),'both versions persist on the task and its execution context');
    assert.ok(previewMemory.every(text=>calls[1].prompt.includes(text)));
    assert.notEqual(calls[1].taskId,calls[0].taskId);
    console.log('PASS selecting receipt sources, project switching, keyboard multiselect, removal, single-source preview/freeze errors, and two versioned bodies and files in exactly one dispatch.');
  } finally { await tab.close(); }
}

async function checkCopiedAnswerSelection() {
  const tab = await browser.newPage({viewport:{width:1320,height:840}});
  tab.setDefaultTimeout(6500);
  const shortcut = process.platform === 'darwin' ? 'Meta' : 'Control';
  const first = '先按项目创建日程。';
  const phrase = '再核对返程班次。';
  const end = '完成验证后回收结果。';
  const rows = Array.from({length:8}, (_,i) => '| 检查点 '+(i+1)+' | 原样保留 |');
  const answer = [first,'### 创建步骤','**'+phrase+'**','| 状态 | 说明 |\n| --- | --- |\n'+rows.join('\n'),
    ...Array.from({length:80}, (_,i) => (i+1)+'. '+('核对计划时间和执行结果。'.repeat(8))),end].join('\n\n');
  const key = 'quandeck.personal-knowledge.v1';
  const editor = tab.getByRole('textbox',{name:'笔记正文'});
  const plane = tab.getByRole('button',{name:'发送选段到帮你管',exact:true});
  const dialog = tab.getByRole('dialog',{name:'发送到帮你管'});
  const card = tab.locator('.qn-comment-card[data-comment-id="answer:copy-fixture"]');
  async function pasteAndPreview(screenshot) {
    await editor.focus();
    await tab.keyboard.press(shortcut+'+a');
    await tab.keyboard.press(shortcut+'+v');
    await tab.keyboard.press(shortcut+'+a');
    await plane.waitFor();
    const result = await plane.evaluate(el => {
      const r=el.getBoundingClientRect();
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === el ||
        el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    assert.ok(result,'visible and clickable at the current scroll position after selecting all');
    if(screenshot) await tab.screenshot({path:path.join(output,screenshot),animations:'disabled'});
    await plane.click();
    await dialog.waitFor();
    const stored = await tab.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='route').body,key);
    const details = dialog.locator('details.qd-note-send-quote');
    if(await details.count()) {
      await details.locator('summary').click();
      assert.ok(await details.locator('p').textContent() === stored,'preview carries the complete saved text');
    } else assert.equal(await dialog.locator('.qd-handoff-source > strong').innerText(),stored);
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    return stored;
  }
  try {
    await openNote(tab);
    await tab.context().grantPermissions(['clipboard-read','clipboard-write'],{origin});
    await tab.evaluate(({key,answer,action}) => {
      const library=JSON.parse(localStorage.getItem(key));
      const note=library.notes.find(n=>n.id==='route');
      note.expansions.push({id:'copy-fixture',at:note.updatedAt,selection:{offset:note.body.indexOf(action),quote:action,before:'周末研讨。',after:''},
        question:'如何改进日程？',answer,sourceIds:[]});
      localStorage.setItem(key,JSON.stringify(library));
      window.dispatchEvent(new Event('quandeck:personal-knowledge'));
    },{key,answer,action});
    await tab.locator('.qn-comment-pin[data-comment-id="answer:copy-fixture"]').click();
    await card.getByRole('button',{name:'回答详情'}).click();
    const followUp=tab.getByRole('dialog',{name:'选段回答'});
    await followUp.getByRole('textbox',{name:'追问'}).waitFor();
    await followUp.getByRole('button',{name:'关闭回答面板'}).click();
    assert.equal(await card.getByRole('button',{name:/发到帮你管|发送选中回答/}).count(),0);
    await card.getByRole('button',{name:'复制回答',exact:true}).click();
    await card.getByRole('button',{name:'已复制',exact:true}).waitFor();
    const copied=await tab.evaluate(()=>navigator.clipboard.readText());
    assert.ok(copied.startsWith(first) && copied.endsWith(end) && copied.includes(phrase));
    assert.ok(!copied.includes('###') && !copied.includes('**'),'copy uses the readable answer');
    assert.equal(copied.match(/核对计划时间和执行结果。/gu)?.length,640);
    assert.equal(copied.match(/检查点 \d+/gu)?.length,8);
    assert.ok(/80[.、)]\s*核对计划时间/u.test(copied),'copied a numbered item');
    const full = await pasteAndPreview('copied-note-select-all.png');
    assert.ok(full.startsWith(first) && full.endsWith(end) && full.includes(phrase));
    assert.equal(full.match(/核对计划时间和执行结果。/gu)?.length,640);
    assert.equal(full.match(/检查点 \d+/gu)?.length,8);
    assert.ok(/80[.、)]\s*核对计划时间/u.test(full),'rich paste preserved the ordered list after the table');
    assert.ok(!full.includes('\\*'),'the transfer has no stray Markdown escapes');

    // Replacing the entire source note detaches the anchor. The same answer
    // remains available in Messages for further copying or a partial selection.
    await tab.getByRole('tab',{name:'地图',exact:true}).click();
    await tab.getByRole('button',{name:'展开右侧分栏',exact:true}).click();
    await tab.getByRole('tab',{name:'消息',exact:true}).click();
    const message=tab.locator('li.qnr-record').filter({has:tab.getByRole('button',{name:/选段回答.*如何改进日程/})});
    await message.locator('button.qnr-record-head').click();
    const line=message.getByText(phrase,{exact:true});
    await line.hover();
    const [from,to]=await line.evaluate(el => {
      const text=el.firstChild;
      return [0,text.length-1].map((at,i) => {
        const range=new Range(); range.setStart(text,at); range.setEnd(text,at+1);
        const r=range.getBoundingClientRect();
        return {x:i ? r.right-1 : r.left+1,y:r.y+r.height/2};
      });
    });
    await tab.mouse.move(from.x,from.y);
    await tab.mouse.down();
    await tab.mouse.move(to.x,to.y,{steps:10});
    await tab.mouse.up();
    assert.equal(await tab.evaluate(()=>getSelection().toString()),phrase);
    await tab.keyboard.press(shortcut+'+c');
    assert.equal(await tab.evaluate(()=>navigator.clipboard.readText()),phrase);
    assert.equal(await plane.count(),0,'selecting the answer does not show editor actions');
    const part=await pasteAndPreview();
    assert.ok(part===phrase || part==='**'+phrase+'**','the partial transfer contains just the selected words and optional bold formatting');
    assert.equal(await editor.innerText(),phrase);

    // Native Chromium copy of a formatted range supplies both HTML and plain text.
    // Include prose on both sides of a rendered table to exercise rich paste.
    await message.locator('.qd-answer-content').evaluate(el => {
      const range=new Range(); range.selectNodeContents(el);
      const selected=getSelection(); selected.removeAllRanges(); selected.addRange(range);
    });
    await tab.keyboard.press(shortcut+'+c');
    const formats=await tab.evaluate(async()=> (await navigator.clipboard.read())[0].types);
    assert.ok(formats.includes('text/html') && formats.includes('text/plain'),'native rich clipboard');
    const rendered=await pasteAndPreview();
    assert.ok(rendered.startsWith(first) && rendered.endsWith(end),'table paste keeps surrounding prose');
    assert.ok(/80[.、)]\s*核对计划时间/u.test(rendered),'native rich paste preserves list numbering');
    assert.ok(rendered.includes('检查点 8') && rendered.includes(phrase) && rendered.length>6000,'table and long body preserved');
    const title=tab.getByRole('textbox',{name:'笔记标题'});
    await title.focus();
    await tab.keyboard.press(shortcut+'+a');
    assert.equal(await plane.count(),0,'select-all in another control leaves note dispatch hidden');

    await tab.locator('.qr-drawer-bar').getByRole('button',{name:'收起右侧分栏',exact:true}).click();
    await tab.getByRole('button',{name:'全屏阅读',exact:true}).click();
    const reader=tab.getByRole('dialog',{name:'笔记全屏阅读'});
    // Some desktop hosts only grant plain-text clipboard permission.
    await tab.evaluate(()=>Object.defineProperty(navigator.clipboard,'write',{value:async()=>{throw new DOMException('Rich clipboard unavailable','NotAllowedError');},configurable:true}));
    const readerCard=reader.locator('[data-answer-card-id="copy-fixture"]');
    const openAnswer=readerCard.getByRole('button',{name:/打开选段回答/});
    assert.equal(await openAnswer.getAttribute('aria-expanded'),'false');
    assert.equal(await readerCard.getByRole('button',{name:'复制回答',exact:true}).count(),0);
    await openAnswer.click();
    await readerCard.getByRole('button',{name:'复制回答',exact:true}).click();
    await reader.getByRole('button',{name:'已复制',exact:true}).waitFor();
    const fromReader=await tab.evaluate(()=>navigator.clipboard.readText());
    assert.equal(fromReader,copied,'both copy actions return the complete readable answer');
    assert.deepEqual(await tab.evaluate(()=>window.noteDispatchCalls),[]);
    console.log('PASS clipboard workflow: collapsed full answer, native partial copy, rich HTML with an 8-row table, paste then select-all of a >6000-character note, exact original in the paper-plane preview, editor-only controls, fullscreen copy, zero dispatch on cancel.');
  } finally { await tab.close(); }
}

async function checkNoteLinks() {
  const tab = await browser.newPage({viewport:{width:1380,height:880}});
  tab.setDefaultTimeout(8000);
  try {
    const drag = await openNote(tab);
    await drag();
    const plane = tab.getByRole('button',{name:'发送选段到帮你管'});
    await plane.waitFor();
    assert.equal(await plane.innerText(),'');
    assert.equal(await plane.getAttribute('aria-keyshortcuts'),null);
    assert.equal(await plane.getAttribute('title'),'发给帮你管');
    await plane.focus();
    await tab.keyboard.press('Enter');
    const dialog = tab.getByRole('dialog',{name:'发送到帮你管'});
    await dialog.waitFor();
    await dialog.getByRole('button',{name:'取消',exact:true}).click();
    assert.equal(await tab.evaluate(()=>window.noteDispatchCalls.length),0);
    const longTitle = '原型交互校验'.repeat(10);
    const ordinaryTitle = '核对周末列车时刻';
    await tab.evaluate(async title => {
      const base=window.noteDispatchStore;
      const project=(await base.load()).project.id;
      const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
      const titles = Array.from({length:7},(_,i)=>'核对旧版说明 '+(i+1)).concat('核对周末列车时刻',title);
      for (const [i,text] of titles.entries()) {
        const created=await base.createTaskWithAttachments(text,[],project,{key:noteTaskKey('route',i,text),title:'关西路线研讨',
          noteSource:{noteId:'route',lineIndex:i}});
        if(!created.ok) throw Error(created.message);
        const overdue=await base.updateProjectPlanning(project,{kind:'task',taskId:created.taskId,fields:{end:'2020-01-01'},
          expectedRevision:(await base.load()).projectPlanning?.revision ?? 0});
        if(!overdue.ok)throw Error(overdue.message);
      }
    },longTitle);
    await tab.getByRole('button',{name:'展开右侧分栏',exact:true}).click();
    const messages=tab.getByRole('tab',{name:'消息',exact:true});
    await messages.click();
    const records=tab.locator('.qr-message-list .qnr-record[data-kind="提醒"]');
    await tab.waitForFunction(()=>document.querySelectorAll('.qr-message-list .qnr-record[data-kind="提醒"]').length===9);
    const active=records.filter({hasText:ordinaryTitle}).getByRole('button').first();
    await active.focus();await active.press('Enter');
    assert.equal(await active.getAttribute('aria-expanded'),'true');
    const source=records.filter({hasText:ordinaryTitle}).getByRole('button',{name:'处理提醒',exact:true});
    await tab.setViewportSize({width:410,height:780});
    await tab.locator('.qr-reading-toggle').click();
    await source.waitFor();
    assert.ok(await source.evaluate(el=>el.getBoundingClientRect().right<=document.documentElement.clientWidth));
    await tab.screenshot({path:path.join(output,'note-linked-tasks.png'),animations:'disabled'});
    await source.focus();await source.press('Enter');
    const inbox=tab.getByRole('main',{name:'Agent 任务收件箱'});
    const selectedTask=inbox.getByRole('button',{name:new RegExp(ordinaryTitle)});
    await selectedTask.waitFor();
    assert.equal(await selectedTask.getAttribute('aria-expanded'),'true');
    await inbox.getByText('截止日期 2020-01-01，任务仍未完成。',{exact:true}).waitFor();
    assert.equal(await tab.evaluate(()=>window.noteDispatchCalls.length),0);
    console.log('PASS keyboard paper-plane/cancel, nine linked desktop reminders, 410px details and keyboard navigation to original task without dispatch.');
  } finally {
    await tab.close();
  }
}

async function checkExplicitTaskTime() {
  const tab=await browser.newPage();
  try {
    const select=await openNote(tab);
    await select();
    await tab.getByRole('button',{name:'发送选段到帮你管'}).click();
    const dialog=tab.getByRole('dialog',{name:'发送到帮你管'});
    await openOptions(dialog);
    assert.equal(await dialog.getByLabel('执行时间').inputValue(),'now');
    await dialog.getByLabel('执行时间').selectOption('scheduled');
    await dialog.getByLabel('开始日期').fill('2099-07-12');
    await dialog.getByLabel('开始时间',{exact:true}).fill('13:45');
    await dialog.getByLabel('预计分钟（可选）').fill('35');
    await dialog.getByRole('button',{name:'发给 Codex'}).click();
    await receipt(tab).filter({hasText:'已排期，到点后派发'}).waitFor();
    const state=await tab.evaluate(async()=>{
      const snap=await window.noteDispatchStore.load();
      const task=Object.values(snap.tasks).find(task=>task.inputs?.some(input=>input.noteSource));
      return {plan:snap.plans.find(plan=>plan.id===task.schedulePlanId),calls:window.noteDispatchCalls.length,sessions:task.sessionIds.length};
    });
    assert.deepEqual([state.plan.date,state.plan.start,state.plan.minutes,state.plan.kind],['2099-07-12','13:45',35,'fixed']);
    assert.equal(state.calls,0);assert.equal(state.sessions,0);
    await tab.evaluate(()=>window.dispatchEvent(new Event('quandeck:show-journal')));
    const taskRow=tab.locator('[data-task]').filter({has:tab.locator('button[aria-label^="调整日程："]')}).first();
    await taskRow.locator('summary').filter({hasText:/任务详情/}).click();
    await taskRow.getByRole('button',{name:/调整日程：/}).click();
    const editor=tab.getByRole('dialog',{name:'调整日程'});
    assert.equal(await editor.getByLabel('开始时间',{exact:true}).inputValue(),'13:45');
    await editor.getByLabel('预计分钟',{exact:true}).fill('40');
    await editor.getByLabel('日程日期',{exact:true}).fill('2099-07-13');
    assert.equal(await editor.getByLabel('开始时间',{exact:true}).inputValue(),'13:45');
    assert.equal(await editor.getByLabel('预计分钟',{exact:true}).inputValue(),'40');
    assert.equal(await editor.getByLabel('安排方式',{exact:true}).inputValue(),'fixed');
    await editor.getByRole('button',{name:'保存安排'}).click();
    await editor.waitFor({state:'detached'});
    const revised=await tab.evaluate(async id=>(await window.noteDispatchStore.load()).plans.filter(plan=>plan.id===id || plan.date==='2099-07-13'),state.plan.id);
    assert.deepEqual(revised.map(plan=>[plan.id,plan.date,plan.start,plan.minutes,plan.kind]),[[state.plan.id,'2099-07-13','13:45',40,'fixed']]);
    console.log('PASS future paper-plane dispatch and moving its existing booking without losing the time, duration or kind.');
  } finally { await tab.close(); }
}

try {
  await checkExplicitTaskTime();
  await checkCopiedAnswerSelection();
  await checkNoteLinks();
  await checkResultContinuation({single:true});
  await checkResultContinuation();
  await checkIntakeAndRecall();
  await checkConflictDispatch();
  const drag = await openNote(page);
  await drag();
  assert.match(await page.evaluate(()=>getSelection().toString()),/比较京都[\s\S]*换乘时间。/);
  const sendPassage = page.getByRole('button',{name:'发送选段到帮你管'});
  assert.equal(await sendPassage.innerText(), '', 'the selection action stays icon-only');
  assert.equal(await sendPassage.getAttribute('title'), '发给帮你管');
  await sendPassage.click();
  const dialog=page.getByRole('dialog',{name:'发送到帮你管'});
  await dialog.waitFor();
  await page.waitForFunction(()=>document.querySelector('.qd-handoff-dialog select option[value=codex]'),null,{timeout:5000}).catch(async()=>{throw Error(await dialog.innerText());});
  assert.equal(await dialog.getByLabel('交给谁').inputValue(),'codex');
  assert.ok(!await dialog.getByRole('textbox',{name:'执行思路'}).isVisible());
  assert.ok(!await dialog.getByRole('group',{name:'工作文件夹'}).isVisible());
  assert.ok(await dialog.getByRole('button',{name:'发给 Codex',exact:true}).isVisible());
  assert.ok(await dialog.locator('.qd-note-recipient img').evaluate(img=>img.complete && img.naturalWidth>0));
  await dialog.screenshot({path:path.join(output,'compact-dispatch.png')});
  await openOptions(dialog);
  const search=dialog.getByRole('textbox',{name:'执行思路'});
  await search.fill('预约');
  await dialog.getByRole('button',{name:'预算约束 → 上限检查',exact:true}).click();
  await dialog.getByRole('button',{name:'移除思路 预算约束 → 上限检查'}).waitFor();
  await search.fill(customTag);
  await search.press('Enter');
  await dialog.getByRole('button',{name:'移除补充 '+customTag}).waitFor();
  await openOptions(dialog);
  await dialog.getByText('随任务发送的 2 条连线').click();
  await dialog.getByText(method,{exact:false}).waitFor();
  await page.screenshot({path:path.join(output,'note-send.png'),animations:'disabled'});
  await dialog.getByRole('button',{name:'发给 Codex'}).click();
  await receipt(page).waitFor();
  const data=await page.evaluate(async()=>({calls:window.noteDispatchCalls,tasks:(await window.noteDispatchStore.load()).tasks}));
  assert.equal(data.calls.length,1);
  const task=Object.values(data.tasks)[0];
  assert.equal(task.inputs[0].noteSource.selection.quote,action+'\n\n'+next);
  const noteList = page.getByRole('complementary',{name:'笔记列表'});
  await receipt(page).getByRole('button',{name:'关闭发送回执'}).click();
  await noteList.getByRole('button',{name:/换乘核对/}).click();
  const linkedTask = page.getByRole('group',{name:'关联任务'}).getByRole('button');
  assert.equal(await linkedTask.count(),0, 'the other note has no link to this task');
  await noteList.getByRole('button',{name:/关西路线研讨/}).click();
  await linkedTask.click();
  await page.getByRole('heading',{name:'帮你管',exact:true}).first().waitFor();
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1, 'opening the existing task does not dispatch again');
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await noteList.getByRole('button',{name:/关西路线研讨/}).click();
  assert.equal(task.inputs[0].noteLogic[0].detail,method);
  assert.ok(task.noteWork);
  const prompt=data.calls[0].prompt;
  assert.ok(prompt.includes(method));
  assert.ok(prompt.includes('先核实每人预算，再剔除超支路线'));
  assert.ok(prompt.includes(customTag));
  assert.deepEqual(task.inputs[0].noteCustomTags,[customTag]);
  assert.ok(prompt.includes(action));
  assert.ok(prompt.includes(next));
  assert.ok(prompt.includes('只执行以下认领事项'));
  assert.ok(!prompt.includes(hidden));
  assert.ok(!prompt.includes('一段无关的换乘备忘'));
  assert.ok(!prompt.includes('提交协议 quandeck.runtime.v1'));
  const taskBrief = prompt.split('\n\n项目记忆（供参考，')[0];
  assert.equal(taskBrief.split(action).length,2,'selected work appears only once in the task brief');
  assert.ok(taskBrief.length<1400,'lightweight instructions: '+taskBrief.length+' characters');
  assert.ok(prompt.includes('项目台账') && prompt.includes('协作黑板'));
  const received=await page.evaluate(async()=>{
    window.noteDispatchEmit({id:'brief-finished',sequence:1,sessionId:'isolated-session',runId:'isolated-run',at:new Date().toISOString(),
      status:'done',turnCompleted:true,reply:{id:'transport-result',text:'京都经大阪换乘，建议预留十五分钟。'}});
    await window.noteDispatchRuntime.flushRuntime();
    return (await window.noteDispatchStore.load()).collaboration;
  });
  assert.equal(received.submissions.length,1,'plain final collected as candidate by the existing claim');
  assert.equal(received.artifacts[0].body,'京都经大阪换乘，建议预留十五分钟。');
  assert.equal(await dialog.count(),0,'successful send returns to the note');
  await drag();await page.getByRole('button',{name:'发送选段到帮你管'}).click();
  await dialog.waitFor();
  await dialog.getByRole('button',{name:'发给 Codex'}).click();
  await page.getByText('已有执行记录，已关联原任务。',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1,'repeated selection has one external execution');
  assert.equal(await dialog.count(),0,'successful send returns to the note');
  await page.evaluate(()=>{
    const key='quandeck.personal-knowledge.v1',library=JSON.parse(localStorage.getItem(key));
    library.inspirationCanvas.links[0].detail='先比较价格，再核对换乘';localStorage.setItem(key,JSON.stringify(library));
  });
  await drag();await page.getByRole('button',{name:'发送选段到帮你管'}).click();await dialog.waitFor();
  await openOptions(dialog);
  await dialog.getByText('随任务发送的 2 条连线').click();
  await dialog.getByText(/先比较价格，再核对换乘/).waitFor();
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1,'changed logic must return to the chooser');
  const projects = () => page.evaluate(() => window.noteDispatchStore.listProjects());
  const [original] = await projects();
  const projectName = '冬季路线比较';
  const newButton = dialog.getByRole('button',{name:'新建项目',exact:true});
  const nameField = dialog.getByRole('textbox',{name:'新项目名称'});
  const create = dialog.getByRole('button',{name:'仅保存任务',exact:true});

  await newButton.click();
  assert.equal(await dialog.getByLabel('交给谁').inputValue(),'','the old project binding is scoped to that project');
  await nameField.fill('   ');
  assert.ok(await create.isDisabled(),'a blank project name cannot be submitted');
  await nameField.fill('取消的项目');
  await dialog.getByRole('button',{name:'选择已有项目',exact:true}).click();
  assert.equal(await dialog.getByLabel('目标项目').inputValue(),original.project.id);
  assert.equal(await dialog.getByLabel('交给谁').inputValue(),'codex');
  await newButton.click();
  await dialog.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal((await projects()).length,1,'cancel creates no project');

  await drag();
  await page.getByRole('button',{name:'发送选段到帮你管'}).click();
  await newButton.click();
  await nameField.fill(projectName);
  await openOptions(dialog);
  await dialog.getByText('随任务发送的 2 条连线').click();
  await dialog.getByText(/先比较价格，再核对换乘/).waitFor();

  await loseNextAcknowledgement(page,'createTaskWithAttachments');
  await create.click();
  await dialog.getByRole('alert').filter({hasText:'未收到确认 · createTaskWithAttachments'}).waitFor();
  const afterFailure = await projects();
  assert.equal(afterFailure.length,2);
  const provisional = afterFailure.find(p=>p.project.name===projectName);
  assert.ok(provisional);
  assert.equal(Object.keys(provisional.tasks).length,1);
  await dialog.getByRole('button',{name:'仅保存任务'}).click();
  const confirmation = receipt(page).filter({hasText:'尚未派发'});
  await confirmation.waitFor();
  await page.getByRole('group',{name:'关联任务'}).getByRole('button',{name:new RegExp(projectName)}).waitFor();
  const afterRetry = await projects();
  assert.equal(afterRetry.length,2,'retry reuses the created project');
  const savedProject = afterRetry.find(p=>p.project.id===provisional.project.id);
  assert.equal(Object.keys(savedProject.tasks).length,1,'retry reuses the saved task');
  const [savedTask] = Object.values(savedProject.tasks);
  assert.equal(savedTask.inputs[0].noteSource.noteId,'route');
  assert.equal(savedTask.inputs[0].noteSource.selection.quote,action+'\n\n'+next);
  assert.equal(savedTask.inputs[0].noteLogic[0].detail,'先比较价格，再核对换乘');
  assert.deepEqual(afterRetry.find(p=>p.project.id===original.project.id).tasks,original.tasks);
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1,'joining a new project does not invoke the old Agent');

  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await noteList.getByRole('button',{name:/关西路线研讨/}).click();
  const associatedTasks = page.getByRole('group',{name:'关联任务'});
  assert.equal(await associatedTasks.getByRole('button').count(),1);
  await associatedTasks.getByText('另 1 项',{exact:true}).waitFor();
  await associatedTasks.getByRole('button',{name:new RegExp(projectName)}).click();
  await page.getByRole('heading',{name:'帮你管',exact:true}).first().waitFor();
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0,'opening after reload does not start another run');

  const retryPage=await browser.newPage({viewport:{width:1380,height:880}});
  retryPage.on('pageerror',e=>errors.push(e.message));
  const selectRetry=await openNote(retryPage);
  await selectRetry();
  await retryPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  const retryDialog=retryPage.getByRole('dialog',{name:'发送到帮你管'});
  await retryDialog.getByRole('button',{name:'新建项目',exact:true}).click();
  const retryName=retryDialog.getByRole('textbox',{name:'新项目名称'});
  await retryName.fill(projectName);
  await loseNextAcknowledgement(retryPage,'createProject');
  const retryCreate=retryDialog.getByRole('button',{name:'仅保存任务',exact:true});
  await retryCreate.click();
  await retryDialog.getByRole('alert').filter({hasText:'未收到确认 · createProject'}).waitFor();
  const projectsAfterLoss=await retryPage.evaluate(()=>window.noteDispatchStore.listProjects());
  const durableId=projectsAfterLoss.find(p=>p.project.name===projectName).project.id;
  assert.equal(projectsAfterLoss.length,2);
  assert.deepEqual(projectsAfterLoss.find(p=>p.project.id===durableId).tasks,{});
  assert.equal(await retryName.inputValue(),projectName);
  await retryCreate.click();
  await receipt(retryPage).filter({hasText:'尚未派发'}).waitFor();
  const projectsAfterRetry=await retryPage.evaluate(()=>window.noteDispatchStore.listProjects());
  assert.equal(projectsAfterRetry.length,2);
  assert.equal(Object.keys(projectsAfterRetry.find(p=>p.project.id===durableId).tasks).length,1);
  assert.deepEqual(projectsAfterRetry.find(p=>p.project.name==='关西旅行').tasks,{});
  console.log('Passed: lost createProject acknowledgement, same name resubmitted, one new project and one task.');

  // A changed background after a lost receipt must not silently dispatch to the already saved project.
  await selectRetry();
  await retryPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  await retryDialog.getByRole('button',{name:'新建项目',exact:true}).click();
  const retryTitle='地形图勘查';
  const retryBackground=retryDialog.getByLabel('项目背景（可选）');
  await retryName.fill(retryTitle);
  await retryBackground.fill('南岸步道已开放。');
  await loseNextAcknowledgement(retryPage,'createProject');
  await retryCreate.click();
  await retryDialog.getByRole('alert').filter({hasText:'未收到确认 · createProject'}).waitFor();
  await retryBackground.fill('北岸步道已开放。');
  await retryCreate.click();
  const mismatch=retryDialog.getByRole('alert').filter({hasText:'已创建的项目'}).filter({hasText:'本次填写'});
  await mismatch.waitFor();
  const mismatchProjects=()=>retryPage.evaluate(async title=>{
    const {projectBackground}=await import('/src/data/projectUnderstanding.ts');
    const items=(await window.noteDispatchStore.listProjects()).filter(item=>item.project.name===title);
    return items.map(item=>({id:item.project.id,background:projectBackground(item),tasks:Object.keys(item.tasks)}));
  },retryTitle);
  const [first]=await mismatchProjects();
  assert.deepEqual(await mismatchProjects(),[{id:first.id,background:'南岸步道已开放。',tasks:[]}]);
  assert.equal(await retryPage.evaluate(()=>window.noteDispatchCalls.length),0);
  await retryDialog.getByRole('button',{name:'使用已创建的项目',exact:true}).click();
  assert.equal(await retryDialog.getByLabel('目标项目').inputValue(),first.id);
  assert.equal((await mismatchProjects())[0].tasks.length,0);
  await retryCreate.click();
  await receipt(retryPage).waitFor();
  const afterChoice=await mismatchProjects();
  assert.equal(afterChoice.length,1);
  assert.equal(afterChoice[0].background,'南岸步道已开放。');
  assert.equal(afterChoice[0].tasks.length,1);
  console.log('Passed: changing only a background after a lost receipt requires explicit reuse; the original background is preserved and the note is separately saved once.');

  const emptyPage=await browser.newPage({viewport:{width:1380,height:880}});
  emptyPage.on('pageerror',e=>errors.push(e.message));
  const selectFirst=await openNote(emptyPage,{withProject:false});
  await selectFirst();
  await emptyPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  const firstDialog=emptyPage.getByRole('dialog',{name:'发送到帮你管'});
  await firstDialog.getByRole('textbox',{name:'新项目名称'}).fill('第一个项目');
  await firstDialog.getByRole('button',{name:'仅保存任务'}).click();
  await receipt(emptyPage).filter({hasText:'尚未派发'}).waitFor();
  const fromEmpty=await emptyPage.evaluate(()=>window.noteDispatchStore.listProjects());
  assert.equal(fromEmpty.length,1);
  assert.equal(fromEmpty[0].project.name,'第一个项目');
  assert.equal(Object.values(fromEmpty[0].tasks)[0].inputs[0].noteLogic[0].detail,method);
  assert.deepEqual(await emptyPage.evaluate(()=>window.workspaceChoices),[],'save only needs no folder');

  for (const profileKind of ['application','legacy','conflicting']) {
    const profilePage=await browser.newPage({viewport:{width:1380,height:880}});
    profilePage.on('pageerror',e=>errors.push(e.message));
    const selectProfile=await openNote(profilePage,{profileKind});
    await selectProfile();
    await profilePage.getByRole('button',{name:'发送选段到帮你管'}).click();
    const profileDialog=profilePage.getByRole('dialog',{name:'发送到帮你管'});
    await profileDialog.getByRole('button',{name:'新建项目',exact:true}).click();
    await profileDialog.getByRole('textbox',{name:'新项目名称'}).fill(projectName);
    if (profileKind==='conflicting') {
      assert.equal(await profileDialog.getByLabel('交给谁').getByRole('option',{name:'Codex'}).count(),0);
      assert.equal(await profileDialog.getByLabel('交给谁').inputValue(),'');
      await profileDialog.getByRole('button',{name:'仅保存任务'}).click();
      await receipt(profilePage).waitFor();
      assert.equal(await profilePage.evaluate(()=>window.noteDispatchCalls.length),0);
      assert.deepEqual(await profilePage.evaluate(()=>window.workspaceChoices),[]);
      console.log('Passed: conflicting legacy profiles offer save only and do not reuse a historical workspace.');
      continue;
    }
    const intake=profileDialog.getByRole('group',{name:'项目信息'});
    assert.deepEqual(await intake.locator('label').evaluateAll(labels=>labels.map(label=>label.firstChild.textContent)),['新项目名称','项目背景（可选）','项目目标']);
    assert.ok(await intake.getByLabel('项目背景（可选）').isVisible());
    assert.ok(await intake.getByRole('button',{name:'添加参考资料'}).isVisible());
    await profileDialog.getByLabel('项目目标').fill('整理春节期间的跨城换乘方案');
    await profileDialog.getByLabel('项目背景（可选）').fill('同行者有大件行李，只选带升降机的车站。');
    if(profileKind==='legacy') await profileDialog.getByLabel('附件 / 参考文件').setInputFiles({
      name:'换乘条件.txt',mimeType:'text/plain',buffer:Buffer.from('车站需要升降机。')
    });
    await profileDialog.getByLabel('交给谁').selectOption('codex');
    await openOptions(profileDialog);
    await profileDialog.getByText('随任务发送的 1 条连线').click();
    await profileDialog.getByText(method,{exact:false}).waitFor();
    const dispatch=profileDialog.getByRole('button',{name:'创建并发送',exact:true});
    const directory=profileDialog.getByRole('group',{name:'工作文件夹'});
    await directory.getByText('自动创建空文件夹').waitFor();
    assert.equal(await directory.getByRole('checkbox',{name:'本次要修改已有产品源码'}).count(),0);
    if (profileKind==='application') await profilePage.screenshot({path:path.join(output,'new-project.png'),animations:'disabled'});
    // Existing source directories can still be chosen explicitly before the first dispatch.
    let custom=false;
    if(profileKind==='legacy') {
      custom=true;
      await profilePage.evaluate(()=>{window.chosenWorkspace='/isolated/new';});
      await directory.getByRole('button',{name:'使用已有文件夹'}).click();
      await directory.getByText('/isolated/new',{exact:true}).waitFor();
    }
    await dispatch.click();
    await receipt(profilePage).waitFor();
    const run=await profilePage.evaluate(async()=>({
      projects:await window.noteDispatchStore.listProjects(), calls:window.noteDispatchCalls,
      choices:window.workspaceChoices, preparations:window.workspacePreparations,
    }));
    const old=run.projects.find(p=>p.project.name==='关西旅行');
    const created=run.projects.find(p=>p.project.name===projectName);
    assert.equal(run.projects.length,2);
    assert.equal(Object.keys(old.tasks).length,0);
    assert.equal(old.runtimeConnections.codex.projectPath,'/isolated/notes-ui');
    const workspacePath=custom ? '/isolated/new' : '/isolated/managed/'+created.project.id;
    if(profileKind==='legacy'){
      assert.equal(created.project.attachments[0].name,'换乘条件.txt');
      assert.equal(created.project.attachments[0].size,Buffer.byteLength('车站需要升降机。'));
      assert.ok(run.calls[0].prompt.includes('/isolated/attachments/换乘条件.txt'));
    }
    assert.equal(created.project.description,'整理春节期间的跨城换乘方案');
    assert.ok(run.calls[0].prompt.includes(created.project.description));
    assert.ok(run.calls[0].prompt.includes('同行者有大件行李，只选带升降机的车站。'));
    assert.equal(created.project.workspacePath,workspacePath);
    assert.equal(created.runtimeConnections.codex.projectPath,workspacePath);
    const [dispatched]=Object.values(created.tasks);
    assert.equal(dispatched.noteWork.agentId,'codex');
    assert.equal(dispatched.inputs[0].noteSource.selection.quote,action+'\n\n'+next);
    assert.equal(dispatched.inputs[0].noteLogic[0].detail,method);
    assert.deepEqual(run.choices,custom?['/isolated/new']:[]);
    assert.deepEqual(run.preparations.map(p=>[p.workspacePath,p.projectId,p.agentId]),[
      [workspacePath,custom ? undefined : created.project.id,undefined],[workspacePath,created.project.id,'codex']
    ]);
    assert.equal(run.calls.length,1);
    assert.equal(run.calls[0].connectionId,'new-project-connection');
    assert.ok(run.calls[0].prompt.includes(method));
    assert.equal(await profileDialog.count(),0);
    await selectProfile();
    await profilePage.getByRole('button',{name:'发送选段到帮你管'}).click();
    await profileDialog.getByRole('button',{name:'发给 Codex'}).click();
    await profilePage.getByText('已有执行记录，已关联原任务。',{exact:true}).waitFor();
    assert.deepEqual(await profilePage.evaluate(()=>window.workspaceChoices),custom?['/isolated/new']:[]);
    assert.equal(await profilePage.evaluate(()=>window.noteDispatchCalls.length),1);
    console.log('Passed: '+profileKind+' Codex profile dispatched with '+(custom?'an explicitly chosen':'a project-specific automatic')+' workspace and deduplicated a repeated send.');
  }
  const savedOnlyPage=await browser.newPage({viewport:{width:1150,height:850}});
  const selectExisting=await openNote(savedOnlyPage,{profileKind:'application'});
  const savedOnly=await savedOnlyPage.evaluate(async()=>(await window.noteDispatchStore.createProject({name:'待整理的行程'})).projectId);
  await selectExisting();
  await savedOnlyPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  const savedDialog=savedOnlyPage.getByRole('dialog',{name:'发送到帮你管'});
  await savedDialog.getByLabel('目标项目').selectOption(savedOnly);
  const suppliedFeedback = '只比较当天仍有座位的直达班次。';
  await savedDialog.getByRole('textbox',{name:'给 AI 的消息'}).fill(suppliedFeedback);
  await savedDialog.getByRole('button',{name:'发给 Codex'}).click();
  await receipt(savedOnlyPage).waitFor();
  const savedRun=await savedOnlyPage.evaluate(async()=>({calls:window.noteDispatchCalls,choices:window.workspaceChoices,snapshot:await window.noteDispatchStore.load()}));
  assert.ok(savedRun.calls[0].prompt.includes(suppliedFeedback));
  await receipt(savedOnlyPage).getByRole('button',{name:'打开任务继续反馈'}).click();
  const composer = savedOnlyPage.getByRole('form',{name:'任务记录编辑框'});
  await composer.getByRole('textbox',{name:'记录进展或补充任务要求'}).fill('请加上托运行李限制。');
  assert.ok(await composer.getByRole('button',{name:'提交给 AI'}).isEnabled());
  await composer.getByRole('button',{name:'提交给 AI'}).click();
  await savedOnlyPage.waitForFunction(async text => {
    const snapshots=await window.noteDispatchStore.listProjects();
    return snapshots.some(snapshot=>Object.values(snapshot.tasks).some(task=>task.inputs?.some(input=>input.text===text)));
  },'请加上托运行李限制。');
  await savedOnlyPage.getByRole('button',{name:'帮你记',exact:true}).click();
  console.log('PASS note feedback included in the Agent prompt and opens the same task feedback composer.');
  assert.deepEqual(savedRun.choices,[]);
  assert.equal(savedRun.snapshot.project.workspacePath,'/isolated/managed/'+savedOnly);
  assert.equal(savedRun.calls.length,1);
  assert.equal(savedRun.calls[0].projectId,savedOnly);
  console.log('Passed: first dispatch from an existing unbound project reserves its own workspace without opening a file picker.');
  // Change the active project and the note. The last successful destination still wins.
  await savedOnlyPage.evaluate(async()=>{
    const store=window.noteDispatchStore;
    const projects=await store.listProjects();
    await store.switchProject(projects.find(entry=>entry.project.name==='关西旅行').project.id);
  });
  await savedOnlyPage.getByRole('button',{name:/编辑器反馈/}).first().click();
  const anotherNote = savedOnlyPage.getByRole('textbox',{name:'笔记正文'}).getByText(feature,{exact:true});
  await anotherNote.click({clickCount:3});
  await savedOnlyPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  assert.equal(await savedDialog.getByLabel('目标项目').inputValue(),savedOnly);
  assert.equal(await savedDialog.getByLabel('交给谁').inputValue(),'codex');
  assert.ok(!await savedDialog.getByRole('textbox',{name:'执行思路'}).isVisible());
  await savedDialog.getByRole('button',{name:'取消'}).click();
  assert.equal(await savedOnlyPage.evaluate(()=>window.noteDispatchCalls.length),1);
  console.log('Passed: another note remembers the previous successful destination without sending or inheriting its method tags.');
  const featurePage=await browser.newPage({viewport:{width:1380,height:880}});
  await openNote(featurePage,{projectName:'帮你记页面优化',profileKind:'application'});
  await featurePage.evaluate(()=>{window.chosenWorkspace='/isolated/materials';});
  await featurePage.getByRole('button',{name:/编辑器反馈/}).first().click();
  const featureText=featurePage.getByRole('textbox',{name:'笔记正文'}).getByText(feature,{exact:true});
  await featureText.click();
  await featurePage.keyboard.press('Meta+a');
  await featurePage.getByRole('button',{name:'发送选段到帮你管'}).click();
  const featureDialog=featurePage.getByRole('dialog',{name:'发送到帮你管'});
  assert.equal(await featureDialog.getByRole('checkbox',{name:'本次要修改已有产品源码'}).count(),0);
  await featureDialog.getByRole('button',{name:'发给 Codex',exact:true}).waitFor();
  await openOptions(featureDialog);
  await featureDialog.getByRole('button',{name:'更换文件夹'}).click();
  await featureDialog.getByText('/isolated/materials',{exact:true}).waitFor();
  await featureDialog.getByLabel('添加任务文件').setInputFiles({name:'brief.txt',mimeType:'text/plain',buffer:Buffer.from('Review the attached table.')});
  await featureDialog.getByText('查看验收与交付').click();
  const verification='粘贴到另一个应用后，内容与原文一致。';
  await featureDialog.getByText(verification,{exact:false}).waitFor();
  await featureDialog.screenshot({path:path.join(output,'feature-task.png'),animations:'disabled'});
  await featureDialog.getByRole('button',{name:'发给 Codex'}).click();
  await featurePage.getByRole('group',{name:'关联任务'}).getByRole('button').first().click();
  const inbox = featurePage.getByRole('main',{name:'Agent 任务收件箱'});
  await inbox.getByRole('button',{name:new RegExp(feature)}).waitFor();
  const detail = inbox.getByRole('region',{name:'任务详情'});
  await detail.getByText('原始需求',{exact:true}).click();
  await detail.getByText(feature,{exact:true}).waitFor();
  const derived=await featurePage.evaluate(async()=>{
    const s=await window.noteDispatchStore.load();
    const [t]=Object.values(s.tasks);
    return {calls:window.noteDispatchCalls, project:s.project.id, task:t, plan:s.projectPlanning.tasks[t.id], spec:s.collaboration.specs.find(x=>x.key===t.id)};
  });
  assert.equal(derived.calls.length,1);
  assert.equal(derived.calls[0].projectId,derived.project);
  assert.equal(derived.calls[0].taskId,derived.task.id);
  assert.equal(derived.calls[0].noteSourceTask,true);
  assert.match(derived.calls[0].prompt, /提交协议 quandeck\.runtime\.v1.*以 <\/quandeck-submission> 结束/);
  assert.match(derived.calls[0].prompt, /先核对当前项目文件夹和实际随附的资料/);
  assert.equal(derived.task.sourceDirectory.path,'/isolated/materials');
  assert.ok(derived.calls[0].prompt.includes('/isolated/attachments/brief.txt'));
  assert.equal(derived.spec.goal,feature);
  assert.ok(derived.spec.criteria.includes(verification));
  assert.ok(derived.calls[0].prompt.includes(verification) && derived.calls[0].prompt.includes(derived.plan.deliverable));
  console.log('Passed: notebook requirement creates an executable project task, persists the derived acceptance and deliverable, opens its project task detail, and submits the same specification to the selected transport.');
  for (const includeAppendix of [false,true]) {
    const documentPage=await browser.newPage();
    await openNote(documentPage,{profileKind:'application'});
    await documentPage.getByRole('button',{name:/资料整理/}).first().click();
    const reportLine=documentPage.getByRole('textbox',{name:'笔记正文'}).getByText('请整理预算表。',{exact:false}).last();
    await reportLine.scrollIntoViewIfNeeded();
    await reportLine.evaluate(el=>{
      el.closest('[contenteditable=true]').focus();
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text=walker.currentNode;
        const start=text.textContent.indexOf('请整理预算表。');
        if (start<0) continue;
        const range=new Range();range.setStart(text,start);range.setEnd(text,start+'请整理预算表。'.length);
        const selected=window.getSelection();selected.removeAllRanges();selected.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        return;
      }
      throw Error('未找到待发送的原文段落');
    });
    await documentPage.getByRole('button',{name:'发送选段到帮你管'}).click();
    const docDialog=documentPage.getByRole('dialog',{name:'发送到帮你管'});
    assert.equal(await docDialog.getByLabel('budget.csv').isChecked(),true);
    const extraDocument=docDialog.getByLabel('appendix.pdf');
    assert.equal(await extraDocument.isVisible(),false);
    await docDialog.getByText('其他笔记附件',{exact:false}).click();
    assert.equal(await extraDocument.isChecked(),false);
    if (includeAppendix) await extraDocument.check();
    await docDialog.getByText('其他笔记附件',{exact:false}).click();
    await docDialog.getByRole('button',{name:'发给 Codex'}).click();
    await documentPage.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const dispatched=await documentPage.evaluate(()=>window.noteDispatchCalls[0]);
    assert.ok(dispatched.prompt.includes('请整理预算表。') && dispatched.prompt.includes('/isolated/attachments/budget.csv'));
    assert.equal(dispatched.prompt.includes('/isolated/attachments/appendix.pdf'),includeAppendix);
    assert.equal((await documentPage.evaluate(()=>window.workspaceChoices)).length,0);
    await documentPage.close();
  }
  console.log('Passed: selected note document bytes forwarded on the default workspace, unrelated file left out.');
  const picturePage=await browser.newPage({viewport:{width:1380,height:880}});
  await openNote(picturePage);
  await picturePage.getByRole('button',{name:/图片反馈/}).first().click();
  const pickPicture=async()=>{
    const line=picturePage.getByRole('textbox',{name:'笔记正文'}).getByText('描述本条的配图',{exact:true});
    await line.scrollIntoViewIfNeeded();
    // The list item also contains two pictures. Select its actual text rather than clicking the centre image.
    const points=await line.evaluate(element=>{
      const text=element.firstChild, length='描述本条的配图'.length;
      return [0,length-1].map((offset,index)=>{
        const part=new Range();part.setStart(text,offset);part.setEnd(text,offset+1);
        const box=part.getBoundingClientRect();
        return {x:index ? box.right-1 : box.left+1,y:box.top+box.height/2};
      });
    });
    await picturePage.mouse.move(points[0].x,points[0].y);
    await picturePage.mouse.down();
    await picturePage.mouse.move(points[1].x,points[1].y,{steps:8});
    await picturePage.mouse.up();
    await picturePage.getByRole('button',{name:'发送选段到帮你管'}).click();
    const dialog=picturePage.getByRole('dialog',{name:'发送到帮你管'});
    const gallery=dialog.getByRole('group',{name:'随任务发送的原文图片'});
    assert.equal(await gallery.getByRole('checkbox').count(),2);
    assert.ok(await gallery.getByLabel('pic14.png').isChecked());
    await gallery.getByLabel('extra14.png').uncheck();
    return dialog;
  };
  const firstPicture=await pickPicture();
  await picturePage.evaluate(()=>window.rejectNextDispatch=true);
  await firstPicture.getByRole('button',{name:'发给 Codex'}).click();
  await picturePage.getByRole('button',{name:'重试派发原任务'}).click();
  await receipt(picturePage).waitFor();
  const secondPicture=await pickPicture();
  await secondPicture.getByRole('button',{name:'发给 Codex'}).click();
  await picturePage.getByText('已有执行记录，已关联原任务。',{exact:true}).waitFor();
  const pictureRun=await picturePage.evaluate(async()=>({tasks:(await window.noteDispatchStore.load()).tasks,calls:window.noteDispatchCalls,ids:window.receivedPictureIds}));
  assert.equal(Object.keys(pictureRun.tasks).length,1);
  const [pictureTask]=Object.values(pictureRun.tasks);
  assert.deepEqual(pictureTask.attachments.map(f=>f.name),['pic14.png']);
  assert.deepEqual(pictureTask.inputs[0].attachments.map(f=>f.name),['pic14.png']);
  assert.equal(pictureRun.calls.length,2);
  assert.deepEqual(pictureRun.ids,['copied-pic14']);
  assert.deepEqual(pictureRun.calls.map(call=>call.noteImageIds),[['copied-pic14'],['copied-pic14']]);
  console.log('Passed: selected item 14, excluded one of its two pictures, sent no neighbor images, and reused the same task and picture after retry and repeat.');
  const captionPage=await browser.newPage({viewport:{width:1380,height:880}});
  await openNote(captionPage);
  await captionPage.getByRole('button',{name:/普通配图说明/}).first().click();
  const captionText='如图对应帮你管的成果，我想继续开发';
  const caption=captionPage.getByRole('textbox',{name:'笔记正文'}).getByText(captionText,{exact:true});
  await caption.click({clickCount:3});
  await captionPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  const captionDialog=captionPage.getByRole('dialog',{name:'发送到帮你管'});
  const captionPictures=captionDialog.getByRole('group',{name:'随任务发送的原文图片'});
  assert.equal(await captionPictures.getByRole('checkbox').count(),1);
  assert.ok(await captionPictures.getByLabel('pic14.png').isChecked());
  await captionDialog.getByRole('button',{name:'发给 Codex'}).click();
  await receipt(captionPage).waitFor({timeout:6000}).catch(async error => {
    throw Error((await captionPage.getByRole('dialog').allTextContents()).join(' ')+' '+error.message);
  });
  const captionRun=await captionPage.evaluate(async()=>({tasks:(await window.noteDispatchStore.load()).tasks,
    call:window.noteDispatchCalls.at(-1),ids:window.receivedPictureIds}));
  assert.deepEqual(captionRun.ids,['copied-pic14']);
  assert.ok(captionRun.call.prompt.includes(captionText));
  assert.deepEqual(captionRun.tasks[captionRun.call.taskId].inputs[0].attachments.map(file=>file.id),captionRun.ids);
  console.log('Passed: a screenshot above a plain “如图” caption crosses the editor paragraph break, appears checked, and reaches the selected agent without another section’s image.');
  const numberedPage=await browser.newPage({viewport:{width:1380,height:880}});
  numberedPage.on('pageerror',e=>errors.push(e.message));
  await openNote(numberedPage);
  await numberedPage.getByRole('button',{name:/编号反馈/}).first().click();
  const item=numberedPage.getByRole('textbox',{name:'笔记正文'}).getByText(numberedRequest,{exact:true});
  await item.click({clickCount:3});
  await numberedPage.getByRole('button',{name:'发送选段到帮你管'}).click();
  await numberedPage.evaluate(()=>{window.rejectNextDispatch=true;});
  await numberedPage.getByRole('dialog').getByRole('button',{name:'发给 Codex'}).click();
  const failed=numberedPage.getByRole('dialog',{name:'派发需要处理'});
  await failed.getByText(/连接暂时不可用/).waitFor();
  await failed.getByRole('button',{name:'重试派发原任务'}).click();
  await receipt(numberedPage).waitFor();
  const retried=await numberedPage.evaluate(async()=>({s:await window.noteDispatchStore.load(),calls:window.noteDispatchCalls}));
  const tasks=Object.values(retried.s.tasks);
  assert.equal(tasks.length,1);
  assert.equal(tasks[0].inputs[0].noteSource.lineIndex,25);
  assert.equal(tasks[0].inputs[0].noteSource.selection.quote,numberedRequest);
  assert.equal(retried.calls.length,2);
  assert.equal(retried.calls[0].taskId,retried.calls[1].taskId);
  assert.ok(retried.calls[1].prompt.includes(numberedRequest));
  assert.ok(!retried.calls[1].prompt.includes('其他反馈'));
  assert.equal(tasks[0].sessionIds.length, 1);
  const session = retried.s.sessions[tasks[0].sessionIds[0]];
  assert.deepEqual(session.previousTurns.map(turn => [turn.dispatchPhase, turn.runtime.dispatchId]),
    [['rejected', retried.calls[0].dispatchId]]);
  assert.equal(session.dispatchPhase, 'acknowledged');
  assert.equal(session.runtime.dispatchId, retried.calls[1].dispatchId);
  console.log('Passed: selected complete numbered item 26, rejected by the isolated driver, retried the same saved task once and accepted it.');
  if(process.env.QUANDECK_UI_NOTE_SELECTION) {
    const sourcePage=await browser.newPage();
    await openNote(sourcePage);
    await sourcePage.getByRole('button',{name:/隔离选段/}).first().click();
    await sourcePage.getByRole('textbox',{name:'笔记正文'}).click();
    await sourcePage.keyboard.press('Meta+a');
    await sourcePage.getByRole('button',{name:'发送选段到帮你管'}).click();
    await sourcePage.getByRole('dialog').getByRole('button',{name:'发给 Codex'}).click();
    await receipt(sourcePage).waitFor();
    const replay=await sourcePage.evaluate(async()=>({s:await window.noteDispatchStore.load(),calls:window.noteDispatchCalls}));
    assert.equal(replay.calls.length,1);
    const quote=Object.values(replay.s.tasks)[0].inputs[0].noteSource.selection.quote;
    assert.ok(quote.length>0 && process.env.QUANDECK_UI_NOTE_SELECTION.includes(quote) && replay.calls[0].prompt.includes(quote));
    console.log('Passed: selected current source text with Command+A and sent through the isolated project transport.');
  }
  assert.deepEqual(errors,[]);
  console.log('Passed: create from an existing project, switch back, cancel, preserve quote and logic, retry after a lost task receipt, empty library, automatic and explicit project folders, and duplicate send receipts.');
  console.log('Lightweight transport: '+prompt.length+' chars; final collected; repeat deduplicated; latest method displayed.');
  console.log('Passed: mouse selection across paragraphs → graph and project → claim → isolated external transport.');
} finally { await browser.close(); }
