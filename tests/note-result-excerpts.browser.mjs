import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-result-excerpts';
await mkdir(out,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:874},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(40000);
  page.setDefaultNavigationTimeout(120000);
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const key='quandeck.personal-knowledge.v1';
  const title='社区开放日 · 体验活动策划';
  const task='整理上次活动的现场反馈，给出本次工作坊的安排建议';
  const reply='## 体验活动建议\n\n上次报名最踊跃的是木工体验。建议分两场开放，每场保留四个临时报名名额。\n\n**讲师安排** 提前一天确认到场时间。\n\n| 场次 | 人数 |\n| --- | --- |\n| 上午 | 16 |\n| 下午 | 18 |\n\n[查看活动流程、材料清单及场地布置图](./docs/guide.md)';
  const attachment='## 现场安排\n\n原件专属段落，入口处增设签到台。\n\n不选这段。\n\n- [x] 已确认志愿者排班\n- [ ] 准备登记表';
  const line='根据现场反馈调整开放日安排。';
  const body='## 工作坊筹备\n\n'+line+'\n\n### 需要提前确认的事项\n\n- 物料清单与采购数量\n- 体验课讲师的到场时间\n- 志愿者分组与分工\n\n## 活动日程\n\n先安排报名，再根据报名情况调整每场人数。';
  const tab=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
  const group=tab.getByRole('article',{name:'春季工作室'});
  const card=group.locator('.qn-work-row').filter({hasText:task});
  const picker=page.getByRole('dialog',{name:'选段加回笔记'});
  const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.id==='excerpt-day'),key);
  const shot=async(name,locator=page)=>locator.screenshot({path:out+'/'+name+'.png',animations:'disabled',timeout:90000});
  async function reopen(){
    await page.reload();
    await button('帮你记').click();
    await button(title).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await card.waitFor();
    await page.evaluate(({text,key})=>{
      window.reads=[];
      window.guide=text;
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,payload)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,payload);
          return true;
        },
        previewRunAttachment:async(runId,path)=>{
          window.reads.push([runId,path]);
          return {kind:'text',text:window.guide,path,name:'guide.md'};
        },
      };
    },{text:attachment,key});
  }
  const checkWidth=async root=>assert.deepEqual(await root.evaluate(node=>{
    const boxes=[node,...node.querySelectorAll('.qn-work-row,.qn-work-pick,.qn-work-files,.qn-work-batch,.qn-work-quick,.qn-excerpt-body')];
    return boxes.filter(box=>box.scrollWidth>box.clientWidth+1).map(b=>[b.className,b.clientWidth,b.scrollWidth]);
  }),[]);
  async function selectText(text){
    const el=card.locator('.qnr-content').first();
    await el.scrollIntoViewIfNeeded();
    const points=await el.evaluate((root,text)=>{
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const n=walker.currentNode,i=n.data.indexOf(text);
        if(i<0)continue;
        return [i,i+text.length].map(at=>{
          const r=new Range();r.setStart(n,at);r.collapse(true);
          const box=r.getBoundingClientRect();
          return {x:box.x+.1,y:box.y+box.height/2};
        });
      }
      throw Error('No matching result text');
    },text);
    await page.mouse.move(points[0].x,points[0].y);
    await page.mouse.down();
    await page.mouse.move(points[1].x,points[1].y,{steps:10});
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>getSelection()?.toString().trim()),text);
    return page.getByRole('toolbar',{name:'回执选段操作'});
  }
  try{
    await page.goto(url);
    await button('帮你记').waitFor();
    console.log('Ready');
    await page.evaluate(async({key,title,task,body,line,reply})=>{
      const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
      const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const noteId='excerpt-day',at=m=>new Date(Date.now()-m*60000).toISOString();
      const note={id:noteId,title,body,revision:1,createdAt:at(70),updatedAt:at(5),attachments:[],history:[],expansions:[],
        todos:[{id:'slot',text:'物料清单与采购数量',lineIndex:6,dueAt:at(-40),createdAt:at(54),dayEnd:false}]};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
      const {projectId}=await api.createProject({name:'春季工作室'});
      const selection=makeSelection(body,body.indexOf(line),body.indexOf(line)+line.length);
      const source={noteId,lineIndex:2,selection};
      const {taskId}=await api.createTaskWithAttachments(task,[],projectId,{key:noteSelectionTaskKey(source,task),title:task,noteSource:source});
      api.mutateRuntimeProject(projectId,p=>{
        const current=p.tasks[taskId],sid='session-example';
        current.sessionIds=[sid];current.createdAt=at(50);current.inputs[0].at=at(50);
        current.manualClosure={manual:'complete',at:at(3)};
        p.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:task,tokens:null,step:null,subAgents:[],
          status:'cancelled',startedAt:at(40),lastActivity:at(8),dispatchPhase:'acknowledged',
          rounds:[{id:'v1',reply:'早期版本，仅提议举办一场。',at:at(25)},{id:'private',reply:'未公开文本',at:at(19)},
            {id:'v2',reply,at:at(8)}],
          runtime:{runId:'run-example',relay:true,purpose:'execution',projectId,taskId,publicReplyIds:['v1','v2'],
            stoppedConfirmed:true,taskInputIds:[current.inputs[0].id]}};
      });
    },{key,title,task,body,line,reply});
    await reopen();
    const splitter=page.getByRole('separator',{name:'调整对话宽度'});
    for(let i=0;i<3;i++)await splitter.press('ArrowLeft');
    assert.equal(await splitter.getAttribute('aria-valuenow'),'31');
    const sidebarWidth=(await tab.boundingBox()).width;
    assert.ok(sidebarWidth>420&&sidebarWidth<445,'sidebar '+sidebarWidth);
    await page.mouse.move(961,775);
    await checkWidth(group);
    await shot('task-card',group);
    await shot('task',tab);
    await shot('note');
    const choose=button('选段加回笔记',card);
    await choose.press('Enter');
    await picker.waitFor();
    assert.equal(await picker.evaluate(node=>getComputedStyle(node).animationName),'none');
    assert.equal(await picker.locator('input:checked').count(),0);
    assert.equal(await button('加入笔记',picker).isDisabled(),true);
    assert.doesNotMatch(await picker.locator('.qn-excerpt-part').allInnerTexts().then(lines=>lines.join('\n')),/布置图|未公开文本|早期版本|原件专属/);
    assert.deepEqual(await page.evaluate(()=>window.reads),[]);
    await page.keyboard.press('Escape');
    await picker.waitFor({state:'hidden'});
    assert.ok(await choose.evaluate(el=>el===document.activeElement));
    assert.equal((await note()).body,body);
    assert.equal(await button('多选',group).count(),0);
    const noBatch=async()=>assert.doesNotMatch(await group.innerText(),/建任务|继续任务|整理成网页|用这版再做/);
    await noBatch();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{
      window.motion=[];
      document.addEventListener('animationstart',event=>{
        if(event.animationName.startsWith('qn-'))window.motion.push(event.animationName);
      });
    });
    const played=async name=>page.waitForFunction(name=>window.motion.includes(name),name);
    await choose.click();
    await played('qn-sheet-enter');
    await picker.waitFor();
    assert.doesNotMatch(await picker.innerText(),/追加到|末尾/);
    await page.keyboard.press('Space');
    await picker.getByText('已选 1 段').waitFor();
    await played('qn-checked');
    await played('qn-count-in');
    await button('清空',picker).click();
    assert.equal(await picker.locator('input:checked').count(),0);
    assert.equal(await button('加入笔记',picker).isDisabled(),true);
    console.log('Checked single-click selection and keyboard controls');
    await picker.getByText('讲师安排',{exact:true}).click();
    await picker.getByText('上午',{exact:true}).click();
    await picker.getByText('已选 2 段').waitFor();
    await checkWidth(picker);
    await shot('picker',picker);
    await button('加入笔记',picker).click();
    await picker.waitFor({state:'hidden'});
    const inserted=(await note()).body;
    assert.ok(inserted.startsWith(body+'\n\n**讲师安排**'));
    assert.ok(inserted.endsWith('| 下午 | 18 |'));
    assert.equal((await note()).todos[0].id,'slot');
    assert.doesNotMatch(inserted,/临时报名名额|早期版本|未公开文本|guide.md/);
    await button('查看位置').click();
    await page.waitForFunction(()=>CSS.highlights.has('qd-recalled-passage'));
    assert.match(await page.evaluate(()=>String([...CSS.highlights.get('qd-recalled-passage')][0])),/讲师安排/);
    await shot('appended');
    await button('撤销插入').click();
    await button('重做插入').waitFor();
    assert.equal((await note()).body,body);
    await button('重做插入').click();
    await button('撤销插入').waitFor();
    assert.equal((await note()).body,inserted);
    await button('选段加回笔记',group).click();
    await picker.getByText('讲师安排',{exact:true}).click();
    await button('加入笔记',picker).click();
    await picker.getByText('所选内容已在笔记中。').waitFor();
    assert.equal((await note()).body,inserted);
    await button('取消',picker).click();
    console.log('Checked append, undo/redo and duplicate prevention');
    await choose.click();
    const source=picker.getByRole('combobox',{name:/选段来源/});
    await picker.getByText('体验活动建议',{exact:true}).click();
    await source.selectOption({index:1});
    await picker.getByText(/原件专属段落/).waitFor();
    assert.equal(await picker.locator('.qn-note-excerpt input').count(),0);
    assert.equal(await picker.locator('input:checked').count(),0);
    await picker.getByText(/已确认志愿者排班/).click();
    await picker.getByText('已选 1 段').waitFor();
    await picker.getByText(/已确认志愿者排班/).click();
    assert.equal(await button('加入笔记',picker).isDisabled(),true);
    await picker.getByText(/原件专属段落/).click();
    await page.evaluate(()=>window.guide+='已更新');
    await button('加入笔记',picker).click();
    await picker.getByText(/原件已变化/).waitFor();
    assert.equal((await note()).body,inserted);
    await page.evaluate(text=>window.guide=text,attachment);
    await button('加入笔记',picker).click();
    await picker.waitFor({state:'hidden'});
    const withFile=inserted+'\n\n原件专属段落，入口处增设签到台。';
    assert.equal((await note()).body,withFile);
    assert.deepEqual(await page.evaluate(()=>window.reads),Array(3).fill(['run-example','./docs/guide.md']));
    console.log('Checked explicit document and stale version');
    await button('查看回复 · '+task,group).click();
    await card.locator('.qnr-content').first().waitFor();
    await played('qn-reveal-result');
    await noBatch();
    assert.equal(await card.locator('.qn-work-utilities,.qn-work-quick,.qn-work-commands,.qn-work-secondary').count(),0);
    assert.doesNotMatch(await card.innerText(),/选段加回笔记|也可直接划选文字|原文与反馈|写进展|已完成/);
    await shot('expanded',card);
    const reader=page.getByRole('dialog',{name:'阅读任务回复'});
    const zoom=button('放大阅读',card);
    await zoom.click();
    await reader.waitFor();
    await checkWidth(reader);
    assert.equal(await reader.evaluate(node=>getComputedStyle(node).animationName),'qn-sheet-enter');
    await shot('reader',reader);
    const checkToolbar=async bar=>{
      await button('加入笔记',bar).waitFor();
      assert.equal(await bar.getByRole('button').count(),4);
      assert.ok(await bar.evaluate(node=>{
        const toolbar=node.getBoundingClientRect(),selected=getSelection().getRangeAt(0).getBoundingClientRect();
        return toolbar.left>=0&&toolbar.right<=innerWidth&&toolbar.top>=0&&toolbar.bottom<=innerHeight&&
          (toolbar.bottom<=selected.top||toolbar.top>=selected.bottom);
      }),'The toolbar must fit the viewport and leave the selection visible');
    };
    const toolbar=await selectText('木工体验');
    await checkToolbar(toolbar);
    await played('qn-clip-enter');
    await shot('reader-selection',reader);
    const disclosure=button('更多选段操作',toolbar);
    const before=await disclosure.boundingBox();
    await disclosure.click();
    await toolbar.getByRole('group',{name:'其他选段操作'}).waitFor();
    await shot('reader-more',reader);
    const after=await disclosure.boundingBox();
    assert.ok(Math.abs(after.y-before.y)<2&&Math.abs(after.x-before.x)<2,'Opening the menu must not displace the toolbar');
    await checkWidth(toolbar);
    await page.keyboard.press('Escape');
    await checkToolbar(toolbar);
    await page.keyboard.press('Escape');
    await toolbar.waitFor({state:'hidden'});
    await reader.waitFor();
    await page.keyboard.press('Escape');
    await reader.waitFor({state:'hidden'});
    assert.ok(await zoom.evaluate(el=>el===document.activeElement));
    await zoom.click();
    await reader.waitFor();
    await reader.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    await selectText('木工体验');
    await button('就这段提问',toolbar).click();
    const question=page.getByRole('dialog',{name:'就这段提问'});
    await question.getByRole('textbox',{name:'补充问题'}).waitFor();
    assert.match(await question.innerText(),/木工体验/);
    await page.keyboard.press('Escape');
    await question.waitFor({state:'hidden'});
    await reader.waitFor();
    await selectText('临时报名名额');
    await button('加入笔记',toolbar).click();
    await reader.waitFor({state:'hidden'});
    assert.equal((await note()).body,withFile+'\n\n临时报名名额');
    await button('撤销插入').click();
    await button('重做插入').waitFor();
    assert.equal((await note()).body,withFile);
    console.log('Checked reader, nested prompts, Escape and direct append. Animations:',await page.evaluate(()=>[...new Set(window.motion)]));
    await page.emulateMedia({reducedMotion:'reduce'});
    await selectText('木工体验');
    await checkToolbar(toolbar);
    await button('加入笔记',toolbar).waitFor();
    await checkWidth(toolbar);
    await page.mouse.move(996,730);
    await shot('text-selection',tab);
    const point=await page.evaluate(()=>{
      const r=getSelection().getRangeAt(0).getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    });
    await page.mouse.move(point.x,point.y);
    await page.mouse.down();
    await page.mouse.move(point.x+22,point.y,{steps:4});
    await page.locator('.qn-drop-orb').waitFor();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal((await note()).body,withFile);
    await page.evaluate(()=>getSelection()?.removeAllRanges());
    await selectText('木工体验');
    await button('加入笔记',toolbar).click();
    await toolbar.waitFor({state:'hidden'});
    assert.equal((await note()).body,withFile+'\n\n木工体验');
    await selectText('体验活动建议');
    await button('加入笔记',toolbar).click();
    await toolbar.waitFor({state:'hidden'});
    const headed=(await note()).body;
    assert.ok(headed.endsWith('体验活动建议'));
    assert.doesNotMatch(headed,/临时报名名额/);
    await card.getByRole('combobox',{name:'选择历史回复'}).selectOption({index:1});
    await card.getByText(/早期版本/).waitFor();
    await selectText('仅提议举办一场');
    await button('加入笔记',toolbar).click();
    await toolbar.waitFor({state:'hidden'});
    const final=headed+'\n\n仅提议举办一场';
    assert.equal((await note()).body,final);
    console.log('Checked pointer selections in the visible reply and history');
    await reopen();
    assert.equal((await note()).body,final);
    await page.getByRole('textbox',{name:'笔记正文'}).getByText('仅提议举办一场',{exact:true}).waitFor();
    await page.setViewportSize({width:1060,height:790});
    await checkWidth(group);
    await shot('narrow',tab);
    await page.evaluate(async({line,title,body})=>{
      delete window.quandeckDesktop;
      const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
      const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
      const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
      const api=new LocalWorkdeckDataSource();
      const project=(await api.listProjects()).find(p=>p.project.name==='春季工作室');
      const projectId=project.project.id,name='安排志愿者值班';
      const source={noteId:'excerpt-day',lineIndex:2,selection:makeSelection(body,body.indexOf(line),body.indexOf(line)+line.length)};
      const {taskId}=await api.createTaskWithAttachments(name,[],projectId,{key:noteSelectionTaskKey(source,name),title,noteSource:source});
      api.mutateRuntimeProject(projectId,p=>{
        const current=p.tasks[taskId],sid='session-volunteer',at=new Date().toISOString();
        current.sessionIds=[sid];
        current.manualClosure={manual:'complete',at};
        const reply=Array.from({length:56},(_,i)=>'第'+(i+1)+'组负责接待。').join('\n\n');
        p.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:name,tokens:null,step:null,subAgents:[],
          status:'cancelled',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',rounds:[{id:'duty',reply,at}],
          runtime:{runId:'run-volunteer',relay:true,purpose:'execution',projectId,taskId,publicReplyIds:['duty'],
            stoppedConfirmed:true,taskInputIds:[current.inputs[0].id]}};
      });
    },{line,title,body});
    await page.setViewportSize({width:1440,height:874});
    await reopen();
    await button('多选',group).click();
    await group.getByLabel('选用 · '+task).check();
    await group.getByLabel('选用 · 安排志愿者值班').check();
    await noBatch();
    await checkWidth(group);
    await shot('selected',tab);
    await shot('selected-note');
    await button('选段加回笔记',group).click();
    const more=button(/显示更多段落/,picker);
    await more.waitFor();
    assert.equal(await picker.getByText('第56组负责接待。',{exact:true}).count(),0);
    await more.click();
    await picker.getByText('第56组负责接待。',{exact:true}).waitFor();
    await picker.getByText(/临时报名名额/).click();
    const search=picker.getByRole('searchbox',{name:'搜索结果段落'});
    await search.fill('第51组');
    await picker.getByText('第51组负责接待。',{exact:true}).click();
    await picker.getByText('已选 2 段').waitFor();
    await button('加入笔记',picker).click();
    await picker.waitFor({state:'hidden'});
    const multi=(await note()).body;
    assert.ok(multi.startsWith(final+'\n\n'));
    assert.match(multi,/第51组负责接待/);
    assert.match(multi,/临时报名名额/);
    assert.doesNotMatch(multi,/第12组负责接待/);
    await button('撤销插入').click();
    await button('重做插入').waitFor();
    assert.equal((await note()).body,final);
    console.log('Checked two tasks, filtering, atomic append and undo');
    await button('取消',group).click();
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('group',{name:'切换工作区'}).getByRole('button',{name:'批注与对话'}).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await choose.click();
    await picker.getByText(/临时报名名额/).click();
    await checkWidth(picker);
    await shot('mobile-picker');
    await page.setViewportSize({width:320,height:620});
    await checkWidth(picker);
    await button('取消',picker).waitFor();
    await page.setViewportSize({width:390,height:844});
    await button('取消',picker).click();
    await button('查看回复 · '+task,card).click();
    await selectText('报名最踊跃');
    await checkToolbar(toolbar);
    await button('加入笔记',toolbar).waitFor();
    await checkWidth(toolbar);
    assert.equal(await toolbar.locator('.qn-clip-rail').evaluate(node=>getComputedStyle(node).animationName),'none');
    await shot('mobile-selection');
    await button('加入笔记',toolbar).click();
    await button('撤销插入').waitFor();
    assert.equal((await note()).body,final+'\n\n报名最踊跃');
    await shot('mobile-saved');
    await button('撤销插入').click();
    await button('重做插入').waitFor();
    assert.equal((await note()).body,final);
    console.log('Checked compact picker, direct selection and undo');
    assert.deepEqual(errors,[]);
    console.log('PASS: result excerpts persisted and the narrow panel fits');
  }catch(error){
    console.error(await page.locator('body').innerText({timeout:10000}).then(s=>s.slice(-1350)).catch(()=>''),errors);
    await shot('failure').catch(()=>{});
    throw error;
  }
});
