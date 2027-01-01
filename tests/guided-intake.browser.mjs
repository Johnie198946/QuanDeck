// Exercise the real launcher, note, project and storage paths with a fresh
// browser profile. Only the desktop transport and the provider are synthetic.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {readIntent} from '../desktop/app/chat-channels.mjs';
import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';

import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT;
if(out)await mkdir(out,{recursive:true});
const key='quandeck.personal-knowledge.v1';
const failures=[];
const benchmark='下周又要讲北岸了，有点乱';
const marker='合成摘录，仅北岸项目可见';
const lighthouse='河畔小径';
const question='请用一句话解释沉没成本';
const timeouts={timeout:45000};
const waitSaved=(page,seed,count=1)=>page.waitForFunction(({key,seed,count})=>{
  const n=JSON.parse(localStorage.getItem(key))?.notes?.find(n=>n.studio?.seed===seed);
  return !!n?.studio?.turns[count-1]?.result;
},{key,seed,count});
async function check(newContext,id,run,reducedMotion='reduce'){
  if(process.env.QD_INTAKE_CASES&&!process.env.QD_INTAKE_CASES.split(',').includes(id))return;
  const context=await newContext({viewport:{width:1440,height:900},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion,serviceWorkers:'block'});
  const page=await context.newPage();
  const errors=[],calls=[];
  page.setDefaultTimeout(9500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  const btn=(name,where=page)=>where.getByRole('button',{name,exact:typeof name==='string'}).first();
  const nav=label=>btn(label,page.getByRole('navigation',{name:'主导航'})).click();
  const input=page.getByLabel('写下想法',{exact:true});
  const choice=page.getByRole('group',{name:'确认项目归属'});
  const dialog=name=>page.getByRole('dialog',{name,exact:true});
  const shot=async name=>{
    if(out)await page.screenshot({path:out+'/'+id+'-'+name+'.png',animations:'disabled'});
  };
  const state=()=>page.evaluate(async key=>{
    const {LOCAL_PROJECTS_KEY}=await import('/src/data/projectStorage.ts');
    const {projectWriting}=await import('/src/data/projections/projectWriting.ts');
    const projects=Object.values(JSON.parse(localStorage.getItem(LOCAL_PROJECTS_KEY))?.projects??{});
    const notes=JSON.parse(localStorage.getItem(key))?.notes??[];
    return {notes,projects:projects.map(s=>({id:s.project.id,name:s.project.name,template:s.project.outcomeNoteTemplate,
      documents:projectWriting(s,notes),groups:s.projectPlanning?.subprojects,tasks:Object.values(s.tasks)}))};
  },key);
  const seed=async(names,task)=>{
    const ids=await page.evaluate(async({names,marker,task})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {prepareArrangement,syncArrangement}=await import('/src/data/workArrangement.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const ids=[];
    for(const name of names){
      const result=await api.createProject({name,...name==='北岸'&&{description:marker},.../旅行|行程/.test(name)&&{outcomeNoteTemplate:'travel'}});
      if(!result.ok)throw Error(result.message);
      const project=result.projectId;
      ids.push(project);
      if(task){
        const batch={project,title:name+'交付',newGroup:name==='北岸'?'印务组':'布展组',request:'安排交付',linked:[],jobs:[{title:task}],expectedRevision:0};
        await syncArrangement(api,await prepareArrangement(api,{batch,refs:[],clips:[],blank:blankNote()}));
      }
    }
    return ids;
    },{names,marker,task});
    await reload();
    assert.equal((await state()).projects.length,names.length);
    return ids;
  };
  const install=()=>page.evaluate(key=>{
    if(window.quandeckDesktop)throw Error('Use a fresh isolated browser');
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
      onNoteAnswerProgress:()=>()=>{},prepareConversation:async()=>{},
      askWorkspaceChat:input=>window.intakeResponse(input,true),
      composeStudio:input=>window.intakeResponse(input,false),
    };
  },key);
  const reload=async()=>{await page.reload(timeouts);await input.waitFor();await install()};
  const submit=async(text,expect,keyboard=false)=>{
    await input.fill(text);
    const button=page.locator('.qds-capture-action .qr-primary-action');
    if(expect)assert.equal((await button.innerText()).trim(),expect);
    if(keyboard)await input.press('Enter');else await button.click();
  };
  const send=async value=>{
    const field=page.getByLabel('继续梳理',{exact:true});
    await field.fill(value);await field.press('Enter');
  };
  const fromProject=async(name,n,travel=false)=>{
    await reload();await nav('帮你管');
    await btn('打开项目：'+name).click();
    const space=page.getByRole('main',{name:'项目空间'});
    await btn('资料与成果',space).click();
    const book=btn('打开项目文档 '+n.title,space);
    await book.waitFor();
    await shot('project');
    await book.click();
    await page.locator(travel?'.qds-work':'.qdw-root').waitFor();
    const after=(await state()).notes.find(m=>m.id===n.id);
    assert.equal(after.studio.work.owner.project,n.studio.work.owner.project);
    assert.equal(after.studio.turns.length,n.studio.turns.length);
    assert.equal(after.body,n.body);
  };
  const fromNotes=async n=>{
    await reload();await nav('帮你记');
    await btn(n.title).click();
    await page.locator('.qds-work,.qdw-root').first().waitFor();
    const after=(await state()).notes.find(m=>m.id===n.id);
    assert.equal(after.studio.turns.length,n.studio.turns.length);
    assert.deepEqual(after.studio.work?.owner,n.studio.work?.owner);
  };
  const fits=async area=>assert.equal(await area.evaluate(n=>n.scrollWidth>n.clientWidth+2),false,'horizontal overflow');
  try{
    await page.exposeFunction('intakeResponse',async(input,workspace)=>{
      const {requestId,noteId,revision,mode,question:q,channel,work,interpret}=input;
      calls.push(input);
      if(id==='retry'&&calls.length===1)throw Error('模拟临时连接中断');
      if(workspace)return {requestId,provider:'test',answer:'已按本次选择核对资料。'};
      const base={requestId,noteId,revision,sourceIds:[noteId+'@'+revision],stats:[{provider:'fixture',requestId}],at:new Date().toISOString()};
      let answer='沉没成本是已经付出且无法收回的成本。',extra={};
      if(interpret){
        const lookup=q===benchmark?'北岸':q.includes('确认印刷')?'确认印刷':undefined;
        const choice=readIntent(JSON.stringify(interpret.clarification?
          {route:'briefing',draft:false,reuse:false}:{ask:'听众是谁，需要准备成稿还是先聊思路？',...lookup&&{quandeck_lookup:lookup}}),interpret,mode,q);
        if(choice.route)return {...base,...choice};
        answer=choice.answer;
        extra={lookup:choice.lookup,clarification:choice.clarification};
      }
      const trip=input.dialogue;
      const shape=readTravelReceipt(trip?{answer:'想安排几个人同行？',area:'海湾',places:[['bay',lighthouse,'海湾','步道','傍晚散步','','海湾步道']]}:
        {answer:channel==='briefing'?'先讲交付情况，再讨论风险。':answer,title:'阶段成果'});
      const result=work&&{answer:'供审阅的初稿',title:channel==='research'?'旅行市场研究':'北岸阶段汇报',links:[],used:[],updates:[],
        blocks:['study','briefing','management'].includes(work.action)?[{id:crypto.randomUUID(),type:'h',text:'阶段成果'},
          {id:crypto.randomUUID(),type:'p',text:channel==='research'?'先区分样本覆盖与可比性。':'风险清单仍需项目负责人核对。'}]:[]};
      if(work?.action==='study'){
        if(work.studyPhase==='outline'){
          result.answer='先核对指标。';
          result.outline={title:'市场研究',focus:'哪些指标可比？',sections:[
            {title:'阶段成果',point:'说明阶段发现',evidence:'汇总表'},
            {title:'样本覆盖',point:'核查统计周期',evidence:'月度数据'}]};
          result.blocks=[];
        }else result.blocks.push({id:crypto.randomUUID(),type:'h',text:'样本覆盖'},{id:crypto.randomUUID(),type:'p',text:'比对统计周期。'});
      }
      return {...base,...extra,mode,shape,work:result,raw:shape.answer};
    });
    await page.goto(url,timeouts);await input.waitFor();
    assert.deepEqual(await state(),{notes:[],projects:[]});
    await install();
    await run({page,btn,nav,input,choice,dialog,shot,state,seed,reload,submit,send,fromProject,fromNotes,fits,calls});
    assert.deepEqual(errors,[]);
    const s=await state();
    console.log('PASS',id,JSON.stringify({projects:s.projects.length,notes:s.notes.length,tasks:s.projects.flatMap(p=>p.tasks).length,calls:calls.length}));
  }catch(e){
    failures.push(id);
    console.error('FAIL',id,e.message.slice(0,550),e.stack?.split('\n').find(l=>l.includes('browser.mjs')),errors,
      (await page.locator('body').innerText().catch(()=>'' )).slice(-580));
    await shot('failed').catch(()=>{});
  }finally{await context.close()}
}
await withIsolatedContexts(async newContext=>{
  await check(newContext,'travel',async({page,btn,submit,shot,choice,state,calls,fromNotes,fromProject,reload,fits})=>{
    const q='我想去海湾玩四天';
    await submit(q);await waitSaved(page,q);await choice.waitFor();
    assert.equal((await state()).projects.length,0);
    assert.equal(calls[0].dialogue,true);
    await fits(choice);await shot('proposal');
    const linked=await confirmTravelProject(page,key);
    assert.equal(linked.studio.kind,'travel');
    assert.equal(calls.length,1);
    const project=(await state()).projects[0];
    assert.equal(project.template,'travel');
    assert.equal(project.documents[0].id,linked.id);
    await btn('想去 · '+lighthouse).click();
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===1,key);
    const n=(await state()).notes[0];
    await shot('linked');await fromNotes(n);await fromProject(project.name,n,true);
    await reload();await submit('继续之前的海湾旅行计划',undefined,true);
    await page.locator('.qds-work').waitFor();
    const after=await state();
    assert.equal(after.notes.length,1);assert.equal(after.notes[0].id,n.id);
    assert.equal(after.notes[0].studio.favorites.length,1);
    assert.equal(after.projects.length,1);assert.equal(calls.length,1);
  });
  await check(newContext,'retry',async({page,btn,submit,choice,state,calls})=>{
    const q='我想去海湾玩四天';
    await submit(q);
    await btn('重试').waitFor();
    assert.equal(await choice.count(),0);assert.equal((await state()).projects.length,0);
    await btn('重试').click();await choice.waitFor();
    const linked=await confirmTravelProject(page,key);
    assert.equal(linked.studio.turns.length,2);
    assert.equal(calls.length,2);
    const s=await state();
    assert.equal(s.projects.length,1);assert.equal(s.notes.length,1);
  });
  await check(newContext,'interrupted',async({page,btn,submit,choice,state,shot,calls,fromNotes,fromProject})=>{
    const q='我想去海湾玩四天';
    await submit(q);await choice.waitFor();
    const n=(await state()).notes[0];
    await btn('新建项目',choice).click();
    await page.evaluate(()=>{
      const host=window.quandeckDesktop,compare=host.compareKnowledge;
      let failed=false;
      host.compareKnowledge=async(a,b)=>{
        if(!failed&&JSON.parse(b).notes[0].studio?.work?.owner){
          failed=true;
          throw Error('模拟笔记写入中断');
        }
        return compare(a,b);
      };
    });
    await btn('创建并关联',choice).dblclick();
    await choice.getByRole('alert').filter({hasText:'继续关联'}).waitFor();
    assert.equal((await state()).projects.length,1);
    assert.equal((await state()).notes[0].studio.work,undefined);
    await shot('resume');
    await fromNotes(n);
    await btn('继续关联「海湾旅行计划」',choice).click();
    await choice.waitFor({state:'hidden'});
    const s=await state();
    assert.equal(s.notes.length,1);assert.equal(s.projects.length,1);
    assert.equal(s.notes[0].studio.work.owner.project,s.projects[0].id);
    assert.equal(calls.length,1);
    await fromProject(s.projects[0].name,s.notes[0],true);
  });
  await check(newContext,'legacy',async({page,nav,btn,seed,submit,choice,dialog,shot,state,calls,reload})=>{
    const [id]=await seed(['海湾旅行计划']);
    await page.evaluate(async id=>{
      const {analysisNoteId}=await import('/src/data/projectAnalysisIdentity.ts');
      const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
      const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
      const {emptyTripPlan,newTripItem}=await import('/src/data/tripPlan.ts');
      const note=blankNote(analysisNoteId(id));
      note.title='海湾旅行计划 · 项目分析';
      note.body='海湾旧路线';
      note.projectTripPlan=emptyTripPlan('海湾旅行计划');
      note.projectTripPlan.days[0].title='海湾旧路线';
      note.projectTripPlan.days[0].items.push(newTripItem('原定灯塔步道'));
      await mutateKnowledge(library=>library.notes.push(note));
    },id);
    const old=(await state()).notes[0];
    const guide=page.locator('.qsg-reader[data-template="travel"]');
    for(const notes of [false,true]){
      await reload();if(notes)await nav('帮你记');
      await submit('继续之前的海湾旅行计划',undefined,notes);
      await guide.getByText(/原定灯塔步道/).first().waitFor();
      assert.equal(calls.length,0);
      assert.equal((await state()).notes.length,1);
    }
    await shot('returned');await reload();
    await submit('继续之前的海湾五天行程');
    const modal=dialog('选择要继续的旅行');
    await modal.getByText(/请核对日期/).waitFor();
    await btn('返回',modal).click();
    await submit('我想去海湾玩四天');await choice.waitFor();
    await btn('继续原计划',choice).click();
    await guide.getByText(/原定灯塔步道/).first().waitFor();
    const s=await state();
    assert.equal(calls.length,1);
    assert.equal(s.projects.length,1);
    assert.deepEqual(s.notes.find(n=>n.id===old.id).projectTripPlan,old.projectTripPlan);
    assert.ok(s.notes.find(n=>n.id!==old.id).studio.turns[0].projectDecision==='resumed');
    await reload();await submit('继续之前的海湾旅行计划');
    await guide.getByText(/原定灯塔步道/).first().waitFor();
  });
  await check(newContext,'briefing',async({page,btn,seed,submit,dialog,shot,state,calls,fromNotes,fromProject,fits})=>{
    const [id]=await seed(['北岸','南岸']);
    const q='帮我把北岸项目本周进展做成工作汇报';
    await submit(q,'一起梳理');
    const form=dialog('整理成');
    const candidate=btn('关联项目 · 北岸',form);
    await candidate.waitFor();await shot('suggestion');await fits(form);
    assert.equal((await state()).notes.length,0);
    assert.equal(await btn('选择成稿项目',form).innerText(),'个人笔记');
    await candidate.click();
    assert.equal(await btn('选择成稿项目',form).innerText(),'北岸');
    assert.equal(calls.length,0);
    await form.getByLabel('主要给谁看？').fill('全体同事');
    await btn('起草工作汇报',form).press('Enter');await waitSaved(page,q);
    const s=await state(),n=s.notes[0];
    assert.equal(n.studio.work.owner.project,id);
    assert.equal(n.studio.format,'工作汇报');
    assert.equal(calls.at(-1).work.action,'briefing');assert.equal(calls.at(-1).question,q);
    assert.equal(s.projects.find(p=>p.id===id).documents[0].id,n.id);
    assert.equal(s.projects.find(p=>p.id!==id).documents.length,0);
    await page.locator('.qdw-root').waitFor();await page.getByText(/供审阅的初稿|风险清单仍需项目负责人核对/).first().waitFor();
    await shot('draft');await fromProject('北岸',n);await fromNotes(n);
    assert.equal((await state()).notes.length,1);
  });
  await check(newContext,'research',async({page,btn,nav,submit,dialog,shot,state,calls,fromNotes,fromProject,fits})=>{
    const q='帮我做一份日本旅游市场研究报告';
    await nav('帮你记');await submit(q,'一起梳理');
    const form=dialog('整理成');
    assert.equal(await btn('做研究报告',form).getAttribute('aria-pressed'),'true');
    await btn('新建项目',form).click();
    await form.getByLabel('新项目名称').fill('旅游市场研究');
    await form.getByLabel('主要给谁看？').fill('运营团队');
    await form.getByLabel('最终格式').selectOption('md');
    await form.getByLabel('希望研究回答什么问题？').fill('哪些市场数据可以比较？');
    await fits(form);await shot('prepare');
    assert.equal(calls.length,0);assert.equal((await state()).projects.length,0);
    await btn('生成研究提纲',form).click();await waitSaved(page,q);
    const s=await state(),n=s.notes[0],p=s.projects[0];
    assert.equal(s.projects.length,1);assert.equal(p.name,'旅游市场研究');
    assert.equal(p.template,'research');assert.equal(n.studio.kind,'note');
    assert.equal(n.studio.work.owner.project,p.id);assert.equal(n.studio.format,'研究报告');
    assert.equal(calls.at(-1).work.action,'study');
    assert.equal(calls.at(-1).work.studyPhase,'outline');
    assert.equal(n.studio.turns[0].work.offer,undefined);
    await btn('确认提纲并生成正文').click();await waitSaved(page,q,2);
    assert.equal(calls.at(-1).work.studyPhase,'write');
    const current=(await state()).notes[0];
    assert.equal(current.body,n.body);
    assert.equal(current.studio.turns.length,2);
    assert.equal(p.documents[0].id,n.id);assert.equal(p.tasks.length,0);
    await page.locator('.qdw-root').waitFor();await page.getByText(/供审阅的初稿|先区分样本覆盖与可比性/).first().waitFor();
    await shot('draft');await fromNotes(current);await fromProject(p.name,current);
    assert.equal((await state()).projects.length,1);
  });
  await check(newContext,'management',async({page,btn,seed,submit,dialog,shot,state,calls,fromNotes,fromProject,fits})=>{
    const [id]=await seed(['北岸','南岸']);
    const q='把北岸的发布任务拆成三项';
    await submit(q,'安排工作');
    const form=dialog('安排工作');
    await form.waitFor();
    assert.match(await btn('所属项目',form).innerText(),/北岸/);
    assert.equal(await form.locator('.qd-arrange-row').count(),3);
    assert.ok((await state()).projects.every(p=>p.tasks.length===0));
    await shot('review');await fits(form);
    await page.setViewportSize({width:414,height:760});
    await fits(form);await shot('narrow');
    await page.setViewportSize({width:1440,height:900});
    await page.keyboard.press('Escape');await form.waitFor({state:'hidden'});
    assert.equal((await state()).notes.length,0);
    await submit(q,'安排工作',true);await btn('确认保存',form).click();
    await form.waitFor({state:'hidden'});
    await page.locator('.qdw-root').waitFor();
    const s=await state(),p=s.projects.find(p=>p.id===id),n=s.notes[0];
    assert.equal(p.tasks.length,3);assert.equal(new Set(p.tasks.map(t=>t.title)).size,3);
    assert.equal(p.documents[0].id,n.id);
    assert.ok(p.tasks.every(t=>t.personalChecklist&&!t.plannedAgentId));
    assert.equal(s.projects.find(p=>p.id!==id).tasks.length,0);
    assert.equal(n.studio.work.owner.project,id);assert.equal(calls.length,0);
    await shot('note');await fromProject(p.name,n);await fromNotes(n);
    const after=await state();
    assert.equal(after.projects.flatMap(p=>p.tasks).length,3);
    assert.deepEqual(after.projects.find(p=>p.id===id).tasks.map(t=>t.id),p.tasks.map(t=>t.id));
  });
  await check(newContext,'quick-switch',async({page,nav,btn,seed,submit,dialog,shot,state,calls})=>{
    const [north]=await seed(['北岸']);
    await submit('把北岸的发布任务拆成三项','安排工作');
    await btn('确认保存',dialog('安排工作')).click();
    const receipt=page.locator('.qd-toast').filter({hasText:'已关联 3 项任务'});
    await receipt.waitFor();
    await nav('首页');
    await receipt.waitFor({state:'detached',timeout:1200});
    await submit(question,'一起梳理');
    await waitSaved(page,question);
    assert.equal(await receipt.count(),0);
    const {notes,projects}=await state();
    assert.equal(notes.find(n=>n.studio?.seed===question).studio.work,undefined);
    assert.equal(projects.find(p=>p.id===north).tasks.length,3);
    assert.equal(projects.length,1);
    assert.equal(calls.length,1);
    assert.equal(calls[0].direct,true);
    await shot('answer');
  });
  await check(newContext,'question',async({page,btn,nav,seed,submit,choice,shot,state,calls,fromNotes,reload})=>{
    await seed(['北岸']);
    await submit(question,'一起梳理');await waitSaved(page,question);
    const saved=await state(),n=saved.notes[0];
    assert.equal(n.studio.kind,'note');assert.equal(n.studio.work,undefined);
    assert.equal(calls.length,1);assert.equal(calls[0].direct,true);
    assert.equal(calls[0].question,question);
    assert.ok(!JSON.stringify(calls).includes(marker));
    await page.getByText('沉没成本是已经付出且无法收回的成本。',{exact:true}).first().waitFor();
    assert.equal(await choice.count(),0);await shot('answer');
    await fromNotes(n);await reload();await nav('帮你记');
    const local='仅本机，今天有哪些任务？';
    await submit(local,'仅在本机查询',true);await waitSaved(page,local);
    assert.equal(calls.length,1);
    const after=await state();
    assert.equal(after.notes[0].studio.turns[0].workspace.localOnly,true);
    assert.equal(after.projects.length,1);assert.equal(after.projects[0].documents.length,0);
    await page.locator('.qds-turn .qds-author b').filter({hasText:'本机'}).first().waitFor();
    await shot('local');await reload();await nav('帮你管');
    await btn('打开项目：北岸').click();
    await btn('资料与成果',page.getByRole('main',{name:'项目空间'})).click();
    assert.equal(await page.getByRole('button',{name:/打开项目文档 /}).count(),0);
  });
  for(const discussion of [true,false])await check(newContext,discussion?'chain':'chain-audience',async({page,seed,choice,submit,send,shot,state,calls,fromNotes,fromProject})=>{
    const [north]=await seed(['北岸','南岸']);
    await submit(benchmark);await choice.waitFor();
    let s=await state(),n=s.notes[0];
    assert.equal(n.studio.work,undefined);
    assert.equal(s.projects.flatMap(p=>p.documents).length,0);
    assert.equal(calls[0].interpret.scope,'note');
    assert.ok(!JSON.stringify(calls).includes(marker));
    assert.equal(n.studio.turns[0].result.clarification,true);
    await shot('lookup');await fromNotes(n);await choice.waitFor();
    await send('是，同一个');await page.locator('.qdw-root').waitFor();
    s=await state();n=s.notes[0];
    assert.equal(calls.length,1);assert.equal(n.studio.turns.length,1);
    assert.equal(n.studio.work.owner.project,north);
    await page.getByText('听众是谁，需要准备成稿还是先聊思路？',{exact:true}).first().waitFor();
    const next=page.getByLabel('向 Agent 提问',{exact:true});
    await next.fill(discussion?'给业务同事讲，先聊思路':'给业务同事讲');
    await next.press('Enter');await waitSaved(page,benchmark,2);
    if(discussion){
      assert.equal(calls.length,2,'a request to discuss the outline goes directly to the current work session');
      assert.equal(calls[1].interpret,undefined);
      assert.equal(calls[1].work.action,'talk');
      assert.ok(calls[1].context.includes(benchmark));
      assert.ok(calls[1].context.includes('听众是谁'));
    }else{
      assert.equal(calls[1].interpret.scope,'work');
      assert.equal(calls[1].interpret.clarification.question,benchmark);
      assert.equal(calls.at(-1).channel,'briefing');
    }
    assert.ok(!JSON.stringify(calls).includes(marker));
    assert.equal(calls.at(-1).noteId,n.id);
    assert.equal(await page.getByText('听众是谁，需要准备成稿还是先聊思路？',{exact:true}).count(),1);
    const clarifying=page.locator('article.answer').filter({hasText:'听众是谁，需要准备成稿还是先聊思路？'});
    assert.equal(await clarifying.count(),1);
    assert.equal(await clarifying.locator('.artifact').count(),0);
    await page.getByText('供审阅的初稿',{exact:true}).first().waitFor();
    n=(await state()).notes[0];
    assert.equal(n.studio.work.owner.project,north);
    await shot('follow');await fromProject('北岸',n);
  });
  await check(newContext,'choose',async({page,seed,submit,choice,state,calls,send,shot,fromProject,fits})=>{
    await seed(['北岸','南岸'],'确认印刷');
    const q='我想梳理确认印刷任务';
    await submit(q,'一起梳理');await choice.waitFor();
    const initial=await state();
    const first=initial.notes.find(n=>n.studio.seed===q);
    const candidates=first.studio.turns[0].projectProposal.matches;
    assert.equal(candidates.length,2);
    assert.match(await choice.innerText(),/北岸 \/ 印务组 \/ 确认印刷/);
    assert.match(await choice.innerText(),/南岸 \/ 布展组 \/ 确认印刷/);
    await fits(choice);await shot('paths');
    await send('是，同一个');await choice.getByRole('alert').waitFor();
    assert.equal((await state()).notes.find(n=>n.id===first.id).studio.work,undefined);
    await send('第二个');await page.locator('.qdw-root').waitFor();
    const s=await state(),n=s.notes.find(n=>n.id===first.id);
    assert.deepEqual(n.studio.work.owner,candidates[1].scope);
    assert.equal(n.relatedWork[0].task,candidates[1].task);
    assert.equal(calls.length,1);
    assert.deepEqual(s.projects.map(p=>p.tasks),initial.projects.map(p=>p.tasks));
    await fromProject(s.projects.find(p=>p.id===n.studio.work.owner.project).name,n);
  });
  await check(newContext,'decline',async({page,seed,submit,choice,state,calls,send,shot})=>{
    await seed(['北岸']);
    await submit(benchmark);await choice.waitFor();await send('都不是');
    await choice.waitFor({state:'detached'});
    assert.equal(calls.length,1);
    await send('我想想该怎么开场');
    await waitSaved(page,benchmark,2);
    assert.equal(await choice.count(),0);
    const s=await state();
    assert.equal(s.notes.length,1);assert.equal(s.notes[0].studio.work,undefined);
    assert.equal(s.notes[0].studio.turns.length,2);
    assert.equal(s.projects.length,1);assert.equal(s.projects[0].documents.length,0);
    assert.equal(s.projects[0].tasks.length,0);await shot('personal');
  });
  await check(newContext,'draft',async({page,btn,seed,submit,choice,state,send,calls} )=>{
    await seed(['北岸']);
    await submit(benchmark);await choice.waitFor();
    const editor=page.getByLabel('继续梳理',{exact:true});
    await editor.fill('临时要补充的发言内容');
    await btn('关联项目',choice).click();
    await choice.getByRole('alert').waitFor();
    assert.equal(await editor.inputValue(),'临时要补充的发言内容');
    assert.equal((await state()).notes[0].studio.work,undefined);
    await send('面向业务团队');await waitSaved(page,benchmark,2);
    await choice.waitFor();
    assert.equal(calls.length,3);
    await send('关联北岸项目');await page.locator('.qdw-root').waitFor();
    const s=await state();
    assert.equal(s.notes[0].studio.work.owner.project,s.projects[0].id);
    assert.equal(s.notes[0].studio.turns.length,2);
    assert.equal(calls.length,3);
  });
  await check(newContext,'reference',async({page,seed,submit,choice,dialog,state,calls,btn,shot,fromNotes})=>{
    const [north]=await seed(['北岸','南岸']);
    await submit(benchmark);await choice.waitFor();
    await btn('仅引用',choice).click();
    const picker=dialog('项目与参考资料');
    assert.ok(await btn('确认',picker).isDisabled());
    await btn(/项目说明/,picker).click();
    await shot('picker');await btn('确认',picker).click();await picker.waitFor({state:'hidden'});
    await page.locator('.qdw-root').waitFor();
    const s=await state(),n=s.notes[0];
    assert.equal(n.studio.work.owner,undefined);
    assert.equal(n.studio.work.refs[0].project,north);assert.equal(n.studio.work.refs[0].text,marker);
    assert.equal(s.projects.flatMap(p=>p.documents).length,0);
    assert.equal(calls.length,1);await fromNotes(n);
  });
  await check(newContext,'project-motion',async({page,seed,submit,choice,state,calls,shot,btn,fits})=>{
    const [id]=await seed(['海湾行程','海湾旅行计划']);
    await page.evaluate(async id=>{
      const {analysisNoteId}=await import('/src/data/projectAnalysisIdentity.ts');
      const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
      const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
      const {emptyTripPlan,newTripDay}=await import('/src/data/tripPlan.ts');
      const note=blankNote(analysisNoteId(id));
      note.title='海湾行程';
      note.projectTripPlan={...emptyTripPlan(note.title),days:Array.from({length:12},()=>newTripDay()),
        schedule:{startDate:'2028-02-04',automaticIds:[],heldIdeaIds:[]}};
      await mutateKnowledge(library=>library.notes.push(note));
    },id);
    const q='我过年想去海湾玩11天';
    await submit(q);await choice.waitFor();
    const rows=choice.locator('.qds-match');
    assert.equal(await rows.count(),2);
    assert.match(await choice.locator('.qds-choice-head').innerText(),/海湾.*11 天/);
    const old=rows.filter({hasText:'海湾行程'});
    assert.match(await old.innerText(),/请核对日期/);
    assert.match(await old.innerText(),/2028-02-04 · 12 天/);
    assert.equal(await rows.filter({hasText:'请核对日期'}).count(),1);
    assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).animationName)),['qds-choice-in','qds-choice-in']);
    await choice.evaluate(n=>Promise.all(n.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    await shot('options');
    const original=await state();
    const resume=btn('继续原计划',old);
    await resume.focus();await page.keyboard.press('Tab');
    assert.equal(await btn('仅引用',old).evaluate(n=>n===document.activeElement),true);
    const transform=()=>old.locator('.qpf-front').evaluate(n=>getComputedStyle(n).transform);
    await choice.evaluate(n=>Promise.all(n.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    const open=await transform();
    await btn('新建项目',choice).focus();
    await choice.evaluate(n=>Promise.all(n.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    assert.notEqual(await transform(),open);
    await resume.hover();
    await choice.evaluate(n=>Promise.all(n.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    assert.equal(await transform(),open);
    await shot('hover');
    await btn('新建项目',choice).press('Enter');
    await choice.getByLabel('新项目名称').press('Escape');
    assert.equal(await choice.getByLabel('新项目名称').count(),0);
    assert.deepEqual(await state(),original,'preview, hover, focus and cancel must not change project or note');
    for(const width of [390,275,220]){
      await choice.evaluate((n,width)=>{n.style.width=width+'px'},width);
      await fits(choice);await fits(old);await shot('width-'+width);
    }
    await choice.evaluate(n=>n.style.removeProperty('width'));
    await page.emulateMedia({reducedMotion:'reduce'});
    await resume.hover();
    assert.equal(await choice.evaluate(n=>n.getAnimations({subtree:true}).length),0);
    await page.evaluate(()=>{document.documentElement.dataset.motion='reduced'});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await btn('关联项目',choice).hover();
    assert.equal(await choice.evaluate(n=>n.getAnimations({subtree:true}).length),0);
    await btn('暂不关联',choice).press('Enter');
    await choice.waitFor({state:'hidden'});
    const after=await state();
    assert.equal(after.projects.length,2);
    assert.equal(after.notes.find(n=>n.studio?.seed===q).studio.work,undefined);
    assert.equal(calls.length,1);
  },'no-preference');
  await check(newContext,'numbers',async({page,seed,submit,choice,state,calls,send,shot})=>{
    await seed(['海湾行程','海湾旅行计划']);
    const q='我想去海湾玩四天';
    await submit(q);await choice.waitFor();
    assert.equal(await choice.locator('.qds-match').count(),2);
    await send('2');await waitSaved(page,q,2);
    assert.equal(calls.at(-1).question,'2');
    const s=await state();
    assert.equal(s.notes[0].studio.work,undefined);
    assert.equal(s.projects.length,2);await shot('dialogue');
  });
  await check(newContext,'clarification',async({page,submit,send,choice,state,calls,shot})=>{
    const q='帮我整理一下';
    await submit(q);await waitSaved(page,q);
    await page.locator('.qds-answer').first().waitFor();
    assert.equal(await choice.count(),0);
    assert.equal(calls[0].interpret.scope,'note');
    await send('面向业务团队');await waitSaved(page,q,2);
    assert.equal(calls[1].interpret.clarification.question,q);
    assert.equal(calls[2].channel,'briefing');
    assert.ok(calls.every(c=>c.noteId===calls[0].noteId));
    const s=await state();assert.equal(s.projects.length,0);assert.equal(s.notes.length,1);
    assert.equal(s.notes[0].studio.turns[1].channel,'briefing');
    await shot('follow');
  });
});
assert.deepEqual(failures,[]);
