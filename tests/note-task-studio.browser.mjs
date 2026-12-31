import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-task-studio';
await mkdir(out,{recursive:true});
const key='quandeck.personal-knowledge.v1',title='开放日筹备会议记录',projectName='春季开放日';
const goal='整理一页访客动线说明，标出每个展区的讲解重点。';
const quote='第一站是互动体验区，现场演示由产品组负责。';
const privateLine='个人备忘，周末取照片。';
const ids=[['codex','Codex'],['antigravity','Antigravity'],['hermes','Hermes']];
await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentProfiles:ids.slice(1)});
  await page.addInitScript(({key,title,quote,privateLine,ids})=>{
    window.motion=[];
    document.addEventListener('animationstart',e=>{
      if(e.target.closest('.qprep-studio'))window.motion.push(e.animationName);
    });
    const at=new Date().toISOString();
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[{
      id:'open-day',title,body:['## 访客路线',quote,'第二站介绍后台监控。','## 材料',privateLine].join('\n\n'),
      createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[],
      studio:{kind:'note',manual:true,fromExisting:true,seed:privateLine,turns:[],clips:[],favorites:[]}
    }]}));
    const profiles=ids.map(([id,name])=>({id:'config-'+id,tool:id,agentId:id,displayName:name,
      scope:'application',projectPath:'/isolated/validation',connectionId:'app-'+id,capabilities:{dispatch:true}}));
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(profiles));
    window.connected=only=>{
      window.liveProfiles=profiles.filter(p=>only.includes(p.agentId));
      window.dispatchEvent(new Event('quandeck:gateway-tested'));
    };
    window.connected(['codex','antigravity']);
    window.addEventListener('DOMContentLoaded',()=>{
      window.quandeckDesktop.agentGateway=async path=>path==='/v1/connections'?{connections:window.liveProfiles}:{};
      window.dispatchEvent(new Event('quandeck:agent-configured'));
    });
  },{key,title,quote,privateLine,ids});
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const launch=button('安排工作'),editor=page.getByRole('dialog',{name:'安排工作',exact:true});
  const objective=editor.getByLabel('希望交付什么？');
  const select=editor.getByLabel('执行方式',{exact:true});
  const route=editor.locator('.qh-task-route');
  const shot=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  const note=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='open-day'),key);
  const work=()=>page.evaluate(async()=>({
    tasks:Object.keys((await window.noteDispatchStore.load()).tasks),
    projects:(await window.noteDispatchStore.listProjects()).map(s=>s.project.id),
    calls:window.noteDispatchCalls.length,preparations:window.workspacePreparations.length
  }));
  async function open(){
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    if(!await launch.isVisible())await button(title).first().click();
    await launch.waitFor();
    assert.equal(await launch.count(),1);
    assert.equal(await button(/^(交给 Agent|继续任务草稿|持续跟进)$/).count(),0);
    await launch.press('Enter');
    await editor.waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='qprep-goal');
  }
  async function checkLayout(name,body=true){
    for(const width of [320,390,768,919,920,1024,1440]){
      await page.setViewportSize({width,height:width<768?750:900});
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      const issue=await editor.evaluate((dialog,body)=>{
        const issues=[];
        const shown=sel=>[...dialog.querySelectorAll(sel)].filter(node=>node.getClientRects().length);
        const edge=dialog.getBoundingClientRect();
        if(edge.left<0||edge.right>innerWidth+1||edge.top<0||edge.bottom>innerHeight+1)issues.push('dialog bounds');
        for(const node of shown('.qprep-pane,.qprep-layout,.modalBody,footer,.qprep-title,.qprep-actions,.qprep-columns,.qd-arrange,.qh-task-tools,#qprep-library,.qprep-chapter,.qprep-options,.qprep-cut')){
          if(node.scrollWidth>node.clientWidth+2)issues.push([node.className,node.scrollWidth,node.clientWidth,
            [...node.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>node.getBoundingClientRect().right+2)
              .slice(0,5).map(n=>n.className||n.nodeName)]);
        }
        for(const node of shown('header button,footer button,.qh-task-tools button,.qprep-actions button')){
          const box=node.getBoundingClientRect();
          if(box.right>edge.right+1||box.left<edge.left-1)issues.push(['button',node.textContent]);
          if(node.closest('footer')&&(box.top<edge.top||box.bottom>edge.bottom+1))issues.push('footer out of view');
        }
        if(body){
          const area=dialog.querySelector('#qprep-goal').getBoundingClientRect();
          const tools=dialog.querySelector('.qh-task-tools').getBoundingClientRect();
          const title=dialog.querySelector('header').getBoundingClientRect();
          const main=dialog.querySelector('.qprep-layout>.modalBody').getBoundingClientRect();
          const rail=shown('#qprep-library')[0]?.getBoundingClientRect();
          const desktop=innerWidth>=920;
          if(area.width<main.width*.73||title.bottom>area.top||area.bottom>tools.top+1||
            (desktop&&area.width<425)||title.width<main.width*.73)issues.push(['goal size/order',area.width,main.width]);
          if(rail){
            if(desktop&&(rail.width<310||rail.left<main.right-1||Math.abs(rail.top-main.top)>1))issues.push('side column');
            if(!desktop&&(rail.top<main.bottom-1||rail.width<edge.width*.94))issues.push('stacked materials');
            if(shown('#qprep-library .find')[0]?.clientWidth<230)issues.push('search width');
          }
        }
        return issues;
      },body);
      if([390,1440].includes(width)||issue.length)await shot(name+'-'+width);
      assert.deepEqual(issue,[],name+' '+width);
    }
  }
  try{
    await openWorkspace(page,url);await open();
    const initial=await work();
    await select.locator('option[value="@auto"]').waitFor({state:'attached'});
    const compact=async()=>{
      assert.equal(await editor.getByRole('button',{name:/^(单项任务|分项安排|预览任务|并行分工|立即执行)$/}).count(),0);
      assert.equal(await editor.locator('header .seg,.qd-parallel-edit,.qd-note-schedule-fields,.qprep-preview').count(),0);
      assert.equal(await editor.getByLabel('执行时间').count(),0);
      assert.equal(await editor.locator('.qh-task-tools > button').count(),3);
      assert.equal(await editor.locator('footer .qprep-actions').count(),1);
      assert.equal(await select.evaluate(el=>getComputedStyle(el).fontWeight),'400');
    };
    await compact();
    assert.equal(await select.locator('option[value="hermes"]').count(),0);
    assert.equal(await objective.inputValue(),'');
    // Both controls must follow the live default without pinning it.
    const originalLogo=await route.locator('img').getAttribute('src');
    await page.keyboard.press('Escape');
    await editor.waitFor({state:'detached'});
    await page.evaluate(()=>window.noteDispatchRuntime.setDefaultAgent('antigravity'));
    await openWorkspace(page);await open();
    await select.locator('option[value="antigravity"]').waitFor({state:'attached'});
    assert.equal(await select.inputValue(),'@auto');
    const nextLogo=await route.locator('img').getAttribute('src');
    assert.notEqual(nextLogo,originalLogo);
    await page.keyboard.press('Escape');
    await editor.waitFor({state:'detached'});
    await page.getByRole('tab',{name:'对话',exact:true}).first().click();
    const receiver=page.locator('select.qd-chat-agent:visible').first();
    assert.equal(await receiver.inputValue(),'@auto');
    assert.equal(await receiver.evaluate(el=>el.parentElement.querySelector('img').getAttribute('src')),nextLogo);
    await receiver.selectOption('antigravity');
    assert.equal(await receiver.evaluate(el=>el.parentElement.querySelector('img').getAttribute('src')),nextLogo);
    await receiver.selectOption('@auto');
    await page.evaluate(()=>window.noteDispatchRuntime.setDefaultAgent('codex'));
    await openWorkspace(page);await open();
    assert.equal(await route.locator('img').getAttribute('src'),originalLogo);
    assert.ok(await button('发送任务',editor).isDisabled());
    assert.ok(await editor.getByLabel('搜索正文和素材').isHidden());
    await checkLayout('compose');
    await objective.fill(goal);
    await editor.evaluate(node=>{window.originalDialog=node});
    const oneDialog=async()=>{
      assert.ok(await editor.evaluate(el=>el===window.originalDialog&&document.querySelectorAll('dialog[open]').length===1));
    };
    await button('取材与要求',editor).press('Enter');
    await editor.locator('.qprep-options button').filter({hasText:quote}).click();
    await checkLayout('materials');
    assert.deepEqual(await page.evaluate(()=>window.motion.filter(n=>/^(qprep-|qd-fly|qd-trace)/.test(n))),[]);
    assert.equal(await editor.locator('.qprep-slip').evaluate(el=>el.getAnimations().length),0);
    await oneDialog();
    const selectedText=await editor.locator('.qprep-stack').innerText();
    assert.ok(selectedText.includes(quote)&&!selectedText.includes(privateLine));
    assert.equal(await objective.inputValue(),goal);
    await button('收起取材与要求',editor).click();
    await compact();
    await shot('ready');
    await editor.locator('#qprep-files').setInputFiles({name:'visitor-guide.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic note attachment')});
    await button('移除附件 visitor-guide.txt',editor).click();
    assert.deepEqual(await editor.locator('.qprep-actions button').allTextContents().then(items=>items.map(t=>t.replace(/\d+/g,''))),['取材与要求','附件']);
    assert.equal(await editor.locator('.qd-note-send-options, #qd-method-search, .qd-requirement').count(),0);
    assert.doesNotMatch(await editor.textContent(),/更多设置|先生成子项目方案|工作文件夹|更换文件夹/);
    await oneDialog();
    await checkLayout('compact');
    await select.selectOption('codex');
    const logo=()=>route.locator('img').first().evaluate(async img=>{await img.decode();return img.currentSrc});
    const original=await logo();
    await select.selectOption('antigravity');
    assert.notEqual(await logo(),original);
    assert.equal(await editor.locator('header .qd-dispatch-flight-people img').evaluate(async img=>{await img.decode();return img.currentSrc}),await logo());
    await page.evaluate(()=>window.connected(['codex']));
    await button('发送任务',editor).waitFor();
    await editor.getByText('Agent 连接已变化，请重新选择。').waitFor();
    assert.ok(await button('发送任务',editor).isDisabled());
    await page.evaluate(()=>window.connected(['codex','antigravity']));
    await select.locator('option[value="antigravity"]').waitFor({state:'attached'});
    await compact();
    await select.selectOption('@auto');
    await select.click();
    await select.and(page.locator(':open')).waitFor();
    await page.keyboard.press('Escape');
    await oneDialog();
    assert.equal(await select.inputValue(),'@auto');
    assert.equal(await objective.inputValue(),goal);
    assert.equal(await logo(),original);
    assert.equal((await note()).taskPreparation,undefined);
    assert.deepEqual(await work(),initial);
    await page.keyboard.press('Escape');await button('继续编辑',editor).press('Enter');
    await objective.waitFor();
    await button('关闭',editor).click();
    await button('放弃修改',editor).click();
    await editor.waitFor({state:'detached'});
    assert.equal((await note()).taskPreparation,undefined);
    assert.deepEqual(await work(),initial);
    assert.ok(await launch.evaluate(el=>el===document.activeElement));
    console.log('PASS one dialog, connected agents only, keyboard/attachment/materials, 7 widths, restored fields, no side effects');
    // The sheet expands around the goal. Verify a real animated transition
    // and reduced-motion parity, including rapid close/reopen and focus.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await launch.click();
    await objective.fill(goal);
    await editor.evaluate(el=>{
      window.originalDialog=el;
      const main=el.querySelector('#qprep-goal');
      window.widths=[];window.record=true;
      const sample=()=>{
        window.widths.push([el.clientWidth,main.clientWidth,el.clientHeight]);
        if(el.querySelector('.qprep-slip').getAnimations().some(a=>a.id==='qprep-collect'))window.sawSlip=true;
        if(window.record)requestAnimationFrame(sample);
      };
      sample();
    });
    await button('取材与要求',editor).click();
    await page.waitForFunction(()=>window.widths.at(-1)[0]>=1044);
    await editor.locator('.qprep-options button').filter({hasText:quote}).click();
    await page.waitForFunction(()=>window.sawSlip);
    await button('收起取材与要求',editor).click();
    await page.waitForFunction(()=>window.widths.at(-1)[0]<=684);
    assert.ok(await editor.locator('.qprep-actions button').first().evaluate(el=>el===document.activeElement));
    await button(/^取材与要求/,editor).click();
    await compact();
    await page.waitForFunction(()=>window.widths.at(-1)[0]>=1044);
    await oneDialog();
    const motion=await page.evaluate(()=>{window.record=false;return {names:window.motion,widths:window.widths}});
    console.log('Animated frames',motion.widths.length,'min goal',Math.min(...motion.widths.map(w=>w[1]).filter(Boolean)),'motions',[...new Set(motion.names)].join(','));
    const growing=motion.widths.slice(0,motion.widths.findIndex(([w])=>w>1044)+1).map(v=>v[2]);
    assert.ok(growing.some(h=>h>growing[0]+3&&h<growing[0]+145),growing.join(','));
    console.log('Opening heights',Array.from(new Set(growing)).join(','));
    assert.ok(motion.widths.some(([w])=>w>700&&w<1030));
    assert.ok(motion.widths.filter(([,w])=>w>0).every(([,w])=>w>=425),JSON.stringify(motion.widths));
    for(const name of ['qprep-arrive','qprep-glide','qprep-trail','qprep-spark','qprep-leaf','qprep-clip','qprep-tick','qprep-sheet'])assert.ok(motion.names.includes(name),name);
    assert.equal(await objective.inputValue(),goal);
    assert.equal(await editor.locator('.qprep-cut').count(),1);
    // App preference also applies when the system still allows animations.
    const previous=await page.evaluate(()=>{
      const old=document.documentElement.dataset.motion;
      document.documentElement.dataset.motion='reduced';
      window.motion=[];
      return old;
    });
    await button(/^移除摘录/,editor).click();
    await button('收起取材与要求',editor).click();
    assert.ok(await editor.evaluate(el=>el.clientWidth<=684));
    await button('取材与要求',editor).click();
    assert.ok(await editor.evaluate(el=>el.clientWidth>=1044));
    await editor.locator('.qprep-options button').filter({hasText:quote}).click();
    await editor.locator('.qprep-cut').waitFor();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    assert.deepEqual(await editor.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.id.startsWith('qprep-')).map(a=>a.id)),[]);
    assert.deepEqual(await page.evaluate(()=>window.motion.filter(n=>/^(qprep-|qd-fly|qd-trace)/.test(n))),[]);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(old=>{
      if(old===undefined)delete document.documentElement.dataset.motion;
      else document.documentElement.dataset.motion=old;
    },previous);
    await button(/^移除摘录/,editor).click();
    await button('收起取材与要求',editor).click();
    assert.deepEqual(await work(),initial);
    console.log('PASS motion, app and system reduced motion, side panel, excerpt feedback, focus and uninterrupted goal');

    await button('保存草稿',editor).click();await editor.waitFor({state:'detached'});
    assert.equal((await note()).taskPreparation.goal,goal);
    await launch.locator('small').filter({hasText:'草稿'}).waitFor();
    await openWorkspace(page);await open();
    assert.equal(await objective.inputValue(),goal);
    await editor.locator('.qprep-project').click();await button('新建项目',editor).click();
    await editor.getByLabel('新项目名称').fill('本次不应创建的项目');
    await shot('new-project');
    await button('选择已有项目',editor).click();
    await editor.getByLabel('目标项目',{exact:true}).waitFor();
    await button('我 · 个人待办',editor).click();
    await button('加入个人待办',editor).waitFor();
    await button('仅保存任务，稍后派发',editor).click();
    await button('仅保存任务',editor).waitFor();
    await page.keyboard.press('Escape');await editor.waitFor({state:'detached'});
    assert.deepEqual(await work(),initial);
    assert.deepEqual(errors,[]);
    console.log('PASS explicit draft save/reload, new project cancellation, manual and save-only modes');
    await launch.click();
    await select.selectOption('antigravity');
    await compact();
    await button('发送任务',editor).click();
    await editor.waitFor({state:'detached'});
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const result=await page.evaluate(async before=>{
      const snap=await window.noteDispatchStore.load();
      const created=Object.values(snap.tasks).filter(task=>!before.includes(task.id));
      if(created.length!==1)throw Error('Expected one new task, got '+created.length);
      const task=created[0],input=task.inputs.find(i=>i.noteSource?.prepared);
      return {timing:snap.plans.find(p=>p.id===task.schedulePlanId&&p.taskId===task.id)?.timing,source:input?.noteSource,text:input?.text,call:window.noteDispatchCalls[0]};
    },initial.tasks);
    assert.ok(result.text?.includes(goal));
    assert.equal(result.timing,'immediate');
    assert.equal(result.call.agentId,'antigravity');
    assert.equal(result.source.noteId,'open-day');
    assert.equal((await work()).tasks.length,initial.tasks.length+1);
    assert.deepEqual(errors,[]);
    console.log('PASS streamlined sheet submits the selected recipient once with no scheduled start');
  }catch(e){
    console.error(errors,(await page.locator('body').innerText()).slice(-640));await shot('error');throw e;
  }
});
