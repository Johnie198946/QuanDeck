import {openWorkspace} from './fixtures/workspace-ready.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/note-dispatch';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai'},async page=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(9000);
  await openWorkspace(page,process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321');
  // Match the same Vite module as the running app, including its HMR cache key.
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(5000);
    window.liveRepository=async()=>{
      const modules=performance.getEntriesByType('resource').filter(r=>new URL(r.name).pathname==='/src/data/repository.ts');
      for(const item of modules) {
        const api=(await import(item.name)).localDataSource;
        if(api.listeners.size>0) return api;
      }
      throw Error('Missing active repository: '+modules.map(m=>m.name).join(', '));
    };
  });
  await openWorkspace(page);
  const ids = await page.evaluate(async()=>{
    const api=await window.liveRepository();
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const ok=value=>{if(!value.ok)throw Error(value.message);return value;};
    if(window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected a fresh browser profile');
    const p=ok(await api.createProject({name:'关西慢旅行',description:'整理冬季出行路线和沿途的落脚点。'})).projectId;
    const text='京都多住一晚。\n\n比较从京都去和歌山的两条走法。';
    const prefix='周末和朋友聊了下旅行，想把赶路的时间留给沿途。\n\n';
    const body=prefix+text+'\n\n温泉旅馆以后再看。';
    const at=new Date().toISOString();
    const note=(id,title,body)=>({id,title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]});
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
      note('trip','京都到和歌山 · 行前随记',body),note('draft','演示提纲','温泉旅馆以后再看。'),
      note('weather','天气备忘','确认到达当天的天气。'),note('map','路线图','请绘制换乘地图。'),
    ]}));
    const send=async(noteId,noteTitle,sourceBody,quote)=>{
      const offset=sourceBody.indexOf(quote), selection=makeSelection(sourceBody,offset,offset+quote.length);
      const ref={noteId,lineIndex:sourceBody.slice(0,offset).split('\n').length-1,selection};
      const key=noteSelectionTaskKey(ref,quote);
      return ok(await api.createTaskWithAttachments(quote,[],p,{key,title:noteTitle,noteSource:ref,dispatch:{agentId:'codex',logic:[]}}));
    };
    const task=(await send('trip','京都到和歌山 · 行前随记',body,text)).taskId;
    const save=async(title,body)=>ok(await api.saveTaskOutput({taskId:task,projectId:p,title,body,status:'published'}));
    await save('方案 A · 京都经大阪','从京都出发，在大阪换乘一次，傍晚到和歌山。');
    await save('方案 B · 京都经天王寺','京都出发，在天王寺停留半天，再前往和歌山。');
    const weather=(await send('weather','天气备忘','确认到达当天的天气。','确认到达当天的天气。')).taskId;
    ok(await api.updateProjectPlanning(p,{kind:'task',taskId:weather,fields:{end:'2020-01-01'},expectedRevision:(await api.load()).projectPlanning?.revision ?? 0}));
    const unrelated=ok(await api.createTaskWithAttachments(text,[],p)).taskId;
    ok(await api.saveTaskOutput({taskId:unrelated,projectId:p,title:'独立任务的成果',body:'不属于任何笔记。',status:'published'}));
    const map=(await send('map','路线图','请绘制换乘地图。','请绘制换乘地图。')).taskId;
    return {p,task,body,text,map};
  });
  const nav=page.getByRole('navigation',{name:'主导航'});
  const notes=async()=>{await nav.getByRole('button',{name:'帮你记',exact:true}).click();};
  const card=id=>page.locator('.qr-library-link[data-library-id="'+id+'"]');
  const trip=card('trip'), badge=trip.locator('.qnr-badge');
  const back=()=>page.getByRole('main').getByRole('button',{name:'帮你记',exact:true}).click();
  const result=page.getByRole('region',{name:'任务结果'});
  const tasks=page.getByRole('region',{name:'本篇项目任务'});
  const history=result.getByLabel('选择历史回复');
  const drawer=page.locator('dialog.qps-task-drawer[open]');
  const close=()=>drawer.getByRole('button',{name:'关闭任务面板'}).click();
  const showTasks=async()=>{
    if(!await tasks.isVisible())await page.getByRole('button',{name:'查看批注与任务',exact:true}).click();
    await tasks.waitFor();
  };
  const unread=async n=>page.waitForFunction(count=>{
    const options=document.querySelectorAll('select[aria-label="选择历史回复"] option');
    return options.length>0&&Array.from(options).filter(o=>o.textContent.includes('未读')).length===count;
  },n);
  const pin=page.locator('.qn-comment-pin');
  await openWorkspace(page);
  await notes();
  assert.equal(await badge.innerText(),'2');
  assert.equal(await card('draft').locator('.qnr-badge').count(),0);
  await trip.click();
  await pin.waitFor();
  assert.equal(await pin.count(),1);
  const first=await page.evaluate(async({p,task,body,text})=>{
    const {resolveNoteRange}=await import('/src/components/knowledge/noteSelectionRange.ts');
    const s=await (await window.liveRepository()).getProjectSnapshot(p);
    const source=s.tasks[task].inputs[0].noteSource.selection;
    if(source.quote!==text)throw Error('wrong source');
    const range=resolveNoteRange(document.querySelector('.qd-writer-content'),document.querySelector('[data-note-source]'),body,source);
    if(!range?.toString().includes('京都多住一晚。')||!range.toString().includes('比较从京都去和歌山'))throw Error('missing paragraph');
    return Array.from(range.getClientRects()).find(r=>r.width>0&&r.height>0).toJSON();
  },ids);
  const box=await pin.boundingBox();
  assert(box.x>first.right && Math.abs(box.y+box.height/2-first.top-first.height/2)<24,JSON.stringify([first,box]));
  await page.screenshot({path:path.join(output,'note-receipt.png')});
  await pin.click();
  await result.locator('.qn-work-text').getByText('京都出发，在天王寺停留半天，再前往和歌山。',{exact:true}).waitFor();
  assert.equal(await drawer.count(),0);
  await unread(1);
  const selected=tasks.locator('.qn-work-row').filter({hasText:'京都多住一晚'}).first();
  await selected.getByRole('button',{name:'收起结果'}).click();
  await selected.getByRole('button',{name:/更多操作/}).click();
  await selected.getByRole('button',{name:'任务详情',exact:true}).click();
  await drawer.getByText(/方案 B · 京都经天王寺|京都出发，在天王寺停留半天/).first().waitFor();
  await drawer.screenshot({path:path.join(output,'note-receipt-detail.png')});
  await close();
  await selected.getByRole('button',{name:/查看成果/}).click();await unread(1);
  assert.equal(await history.locator('option').count(),2);
  await history.selectOption({index:1});
  await unread(0);
  const earlier=result.locator('.qn-work-text').getByText('从京都出发，在大阪换乘一次，傍晚到和歌山。',{exact:true});
  await earlier.waitFor();
  assert.equal(await page.getByText('独立任务的成果',{exact:true}).count(),0);
  await page.evaluate(async({task,p})=>{
    const api=await window.liveRepository();
    const r=await api.saveTaskOutput({taskId:task,projectId:p,title:'车票汇总',body:'## 换乘时刻\n\n| 出发 | 到达 |\n| --- | --- |\n| 京都 | 大阪 |\n\n[换乘说明](https://example.org/route)',status:'published'});
    if(!r.ok)throw Error(r.message);
  },ids);
  await unread(1);
  assert.equal(await history.locator('option').count(),3);
  assert.equal(await history.evaluate(s=>s.selectedIndex),2);
  await earlier.waitFor();
  await result.getByRole('button',{name:'回到最新'}).waitFor();
  await openWorkspace(page);await notes();assert.equal(await badge.innerText(),'1');
  await trip.click();await pin.click();await unread(0);
  await result.getByRole('heading',{name:'换乘时刻'}).waitFor();
  await result.getByRole('cell',{name:'京都'}).waitFor();
  assert.equal(await result.getByRole('link',{name:'换乘说明'}).getAttribute('href'),'https://example.org/route');
  await back();await badge.waitFor({state:'hidden'});await card('weather').click();
  await showTasks();
  await tasks.getByRole('button',{name:/打开任务 · 确认到达当天的天气/}).click();
  await drawer.getByText(/确认到达当天的天气/).first().waitFor();
  await close();await back();
  await page.evaluate(async({p,text})=>{
    const api=await window.liveRepository();
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(l=>{l.notes.find(n=>n.id==='draft').body=text;});
    const ref={noteId:'draft',lineIndex:0,selection:makeSelection(text,0,text.length)};
    const r=await api.createTaskWithAttachments(text,[],p,{title:'演示提纲',key:noteSelectionTaskKey(ref,text),noteSource:ref,dispatch:{agentId:'codex',logic:[]}});
    if(r.dispatchMode!=='joined') throw Error('Expected corresponding tasks to join: '+JSON.stringify(r));
  },ids);
  await badge.waitFor();
  for(const id of ['trip','draft']){
    await card(id).click();await showTasks();
    const shared=tasks.getByRole('button',{name:/查看成果 · 京都多住一晚/});
    assert.equal(await shared.count(),1);
    await shared.click();
    await result.getByRole('heading',{name:'换乘时刻'}).waitFor();
    assert.equal(await history.locator('option').count(),3);
    await history.selectOption({index:2});
    await earlier.waitFor();
    await back();
  }
  await page.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(l=>{const n=l.notes.find(n=>n.id==='trip');n.body='我今天只写一段新的想法。';n.revision++;});
  });
  await trip.click();
  await showTasks();
  assert.equal(await pin.count(),0);
  await tasks.getByRole('button',{name:/查看成果/}).first().click();
  await result.getByRole('heading',{name:'换乘时刻'}).waitFor();
  await history.selectOption({index:2});
  await earlier.waitFor();
  await page.screenshot({path:path.join(output,'recovered.png')});
  await back();
  await page.evaluate(async({p,map})=>{
    const api=await window.liveRepository();
    const other=await api.createProject({name:'另一个项目'});
    if((await api.load()).project.id!==other.projectId)throw Error('Expected inactive origin project');
    api.mutateRuntimeProject(p,s=>{
      const at=new Date().toISOString();
      s.sessions['source-stop']={id:'source-stop',agentId:'codex',title:'请绘制换乘地图。',taskId:map,origin:'dispatch',dispatchPhase:'acknowledged',
        status:'failed',failure:'模型暂不可用，请切换模型后重试。',lastActivity:at,endedAt:at,startedAt:at,step:{completed:0,total:1,label:'准备执行'},
        rounds:[],subAgents:[],tokens:null};
      s.tasks[map].sessionIds.push('source-stop');
    });
  },ids);
  await card('map').locator('.qnr-badge').waitFor();
  await card('map').click();
  await showTasks();
  await tasks.getByRole('button',{name:/打开任务 · 请绘制换乘地图/}).click();
  await drawer.getByText(/请绘制换乘地图/).first().waitFor();
  await drawer.getByText(/模型暂不可用/).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('OK: multi-paragraph original, exact older result, source note badges, live arrival, persistent read, overdue alert, one joined task with the same three results on both notes, replaced source fallback, inactive project receives source failure without a plan.');
});
