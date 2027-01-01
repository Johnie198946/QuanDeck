import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4441';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/project-choices';
await mkdir(out,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:885}},async page=>{
  page.setDefaultTimeout(8500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const shot=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  const projectName='春季旅行',original='首晚住大阪，第二晚住大阪。',alternative='第一天改成直接去京都住宿，返程前一晚住大阪。';
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'}).first();
  const dialog=name=>page.getByRole('dialog',{name});
  const compare=dialog('核对收藏方案');
  const old=dialog('明确项目范围'),draft=dialog('确认拆分方案');
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const notice=page.locator('.qo-notice:visible').filter({hasText:'改去京都'}).first();
  const choice=async()=>page.evaluate(async()=>{
    const [{projectSources},{readKnowledge}]=await Promise.all([import('/src/data/projections/projectPlanContext.ts'),import('/src/data/knowledgeStore.ts')]);
    const [s]=await window.noteDispatchStore.listProjects();
    const {items,issues}=projectSources(await readKnowledge(),s);
    return {selected:issues[0]?.selected?.value,keep:issues[0]?.parallel,issues:issues.length,count:items.length,
      drafts:s.projectPlanning?.outlines?.length||0,tasks:Object.keys(s.tasks).length};
  });
  async function fit(root,width){
    await page.setViewportSize({width,height:width<=390?730:885});
    await root.waitFor();
    const bad=await root.evaluate(el=>[el,...el.querySelectorAll('.qchoice-content,.qchoice-option,.qo-body,footer')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className));
    assert.deepEqual(bad,[],width+' horizontal overflow '+bad);
  }
  async function seed(){
    await page.evaluate(async({original,alternative})=>{
      const [{guideOwner},{bindOutcomeDays},{mutateKnowledge} ]=await Promise.all([
        import('/src/data/projectOutcome.ts'),import('/src/data/travelOutcome.ts'),import('/src/data/knowledgeStore.ts')]);
      const [s]=await window.noteDispatchStore.listProjects();
      const project=s.project;
      const at='2026-01-21T12:00:00Z';
      await mutateKnowledge(library=>{
        const owner=guideOwner(library,project);
        const travel=bindOutcomeDays(owner,project.name,{startDate:'2031-03-04',dayCount:12,
          days:[{day:2,text:'大阪站附近住宿两晚，需核实寄存行李。'},{day:12,text:'关西机场返程。'}]});
        owner.projectOutcome={id:'previous',title:'春季旅行计划',template:'travel',at,sources:[],travel,body:'希望少拖行李，抵达日有时间休息。'};
        const ticket={version:1,outbound:{segments:[{airline:'示例航空',from:'HKG',to:'KIX',number:'QX110',departure:'2031-03-05T04:00',arrival:'2031-03-05T08:20'}]},
          returning:{segments:[{airline:'示例航空',from:'KIX',to:'HKG',number:'QX111',departure:'2031-03-15T16:00',arrival:'2031-03-15T19:40'}]}};
        owner.projectFlights=[{id:'demo',revision:'1',fields:{collectionStatus:'saved',collectedAt:at,sourceProjectId:project.id,itinerary:JSON.stringify(ticket)}}];
        library.notes.unshift({id:'note',title:'旅行想法',body:alternative,createdAt:at,updatedAt:at,revision:1,history:[],expansions:[],attachments:[],
          records:[{id:'one',createdAt:at,title:'首晚安排',body:original,project:{id:project.id,name:project.name}}]});
      });
      const saved=await window.noteDispatchStore.updateProjectPlanning(project.id,{kind:'outline',action:'propose',expectedRevision:s.projectPlanning?.revision??0,
          source:{text:'第一天改去京都，返程前一晚比较大阪和东京',agentId:'codex',instruction:'拆分住宿调整',attachments:[]},
          response:{understanding:'核对两处住宿和行李安排。',groups:[],questions:['请提供现有行程和往返航班。']}});
      if(!saved.ok)throw Error(saved.message);
    },{original,alternative});
  }
  try {
    await installNoteBridge(page,{projectName,profileKind:'application'});
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      window.quandeckDesktop.planNoteSubprojects=async request=>{
        const [{planningContext},{readKnowledge}]=await Promise.all([import('/src/data/projectOutlines.ts'),import('/src/data/knowledgeStore.ts')]);
        const s=await window.noteDispatchStore.getProjectSnapshot(request.projectId);
        const memory=planningContext(s,await readKnowledge());
        window.checked={memory,request};
        if(!memory.projectPlan?.days?.[0]?.date || !memory.savedFlights?.length)throw Error('缺少原行程');
        return {questions:[],planRevision:memory.revision,understanding:'首晚已选择京都，保留其余日程。返程从关西起飞，优先核对大阪。',
          groups:[{name:'首晚住宿',tasks:[{title:'核实京都住宿和行李寄存',goal:'抵达时段和次日衔接',owner:'agent'}]},
            {name:'返程',tasks:[{title:'核对购物与去机场的时间',goal:'比较两地交通',owner:'agent'}]}]};
      };
    }));
    await page.goto(origin);
    await page.waitForFunction(()=>window.noteDispatchStore);
    await seed();
    await page.reload();
    await button('帮你记').click();
    if(!await editor.isVisible())await button(/旅行想法/).click();
    const line=editor.getByText(alternative,{exact:true}).first();
    await line.scrollIntoViewIfNeeded();
    const pos=await line.evaluate(el=>{
      const range=new Range();range.selectNodeContents(el);const r=range.getBoundingClientRect();
      return [r.left+1,r.right-1,r.top+r.height/2];
    });
    await page.mouse.move(pos[0],pos[2]);await page.mouse.down();
    await page.mouse.move(pos[1],pos[2],{steps:12});await page.mouse.up();
    await button('收藏选段到项目').click();
    const favorite=dialog('收藏到项目');
    await favorite.getByRole('combobox',{name:'搜索项目名'}).fill(projectName);
    await favorite.getByRole('option',{name:projectName,exact:true}).click();
    await button('收藏到 1 个项目',favorite).click();
    await favorite.waitFor({state:'detached'});
    const reminder=page.locator('.qchoice-receipt .qchoice-flag');
    await reminder.waitFor();await shot('notice');
    await reminder.press('Enter');
    await compare.waitFor();
    assert.equal(await compare.getByRole('radio').count(),3);
    assert.match(await compare.innerText(),/08:20/);
    await button('稍后决定',compare).click();
    assert.ok(await reminder.evaluate(el=>document.activeElement===el));
    assert.equal((await choice()).selected,undefined);
    await button('关闭收藏提醒').click();
    await button('首页').click();await notice.click();await old.waitFor();
    assert.match(await old.innerText(),/3 月 5 日 08:20 抵达/);
    assert.match(await old.getByRole('region',{name:'需要确认的问题'}).innerText(),/请提供现有行程/);
    assert.equal(await old.locator('.qo-send').count(),0);
    await fit(old,320);await fit(old,1440);
    const clearance=await old.locator('.qo-scope .qo-landscape').evaluate(async element=>{
      await Promise.allSettled(element.getAnimations({subtree:true}).map(animation=>animation.finished));
      const bird=element.querySelector('.qo-bird.is-near').getBoundingClientRect();
      const flag=element.querySelector('.qo-flag').getBoundingClientRect();
      return bird.top-flag.bottom;
    });
    assert(clearance>2,'the approaching bird must stay clear of the flag');
    await shot('outline');
    const basis=old.locator('.qo-basis');
    await basis.locator('details > summary').first().click();
    await basis.getByText('春季旅行计划',{exact:true}).click();
    assert.match(await basis.innerText(),/少拖行李/);
    assert.match(await basis.innerText(),/QX110/);
    await basis.getByText(/项目收藏 ·/).click();
    await fit(old,320);await fit(old,1440);
    await basis.locator('details > summary').first().click();
    await old.locator('.qchoice-flag').click();
    await compare.getByRole('radio',{name:'京都'}).press('Space');
    await fit(compare,320);await shot('compare-mobile');
    await fit(compare,1440);await shot('compare');
    await button('采用京都',compare).click();await compare.waitFor({state:'detached'});
    await old.getByText('已选方案',{exact:true}).waitFor();
    assert.equal((await choice()).selected,'京都');
    assert.match(await old.locator('.qchoice-flag').innerText(),/报告待核对/);
    await button('沿用现有资料继续',old).click();
    await draft.waitFor();
    const calls=await page.evaluate(()=>window.checked);
    assert.equal(calls.memory.blackboard.collectionChoices[0].selected,'京都');
    assert.equal(calls.request.previous.questions.length,1);
    assert.equal((await choice()).tasks,0);
    assert.equal((await choice()).drafts,1);
    await shot('revised');
    await button('稍后继续',draft).click();
    await page.reload();await button('帮你管').click();
    await button('打开项目：'+projectName).click();
    await button(/^资料收藏/).click();
    const stored=page.locator('.qsc-collection .qchoice-flag');
    await stored.waitFor();
    assert.match(await stored.innerText(),/京都/);await shot('collection');
    await stored.press('Enter');
    await button('撤回选择',compare).click();await compare.waitFor({state:'detached'});
    assert.equal((await choice()).selected,undefined);
    await stored.click();await compare.getByRole('radio',{name:/并列保留/}).check();
    await button('保留这些方案',compare).click();await compare.waitFor({state:'detached'});
    assert.equal((await choice()).keep,true);
    assert.equal((await choice()).count,3);
    await button('资料与成果',page.getByRole('navigation',{name:'项目空间页面'})).click();
    await button(/^(行程攻略|成果笔记)$/).click();
    const inReport=page.locator('.qsg-reader .qchoice-flag').first();
    await inReport.waitFor();
    assert.match(await inReport.innerText(),/并列保留/);
    await inReport.click();
    await compare.getByRole('radio',{name:'大阪'}).check();
    await button('采用大阪',compare).click();
    await compare.waitFor({state:'detached'});
    assert.equal((await choice()).selected,'大阪');
    assert.equal((await choice()).tasks,0);
    await shot('report');
    assert.deepEqual(errors,[]);
    console.log('PASS • note selection → compare • defer • legacy draft → reuse • keyboard, narrow widths • choose, reopen, undo, keep both');
  } catch(error){
    await shot('failure');
    console.error('Page errors',errors,await page.locator('body').innerText().then(t=>t.slice(-600)));
    throw error;
  }
});
