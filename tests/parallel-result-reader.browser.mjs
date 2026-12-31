import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/parallel-result-reader';
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
await mkdir(output,{recursive:true});
const projectName='展览筹备';
const duties=['核对入场时间','复算门票费用','整理接驳班次','核对场馆容量'];
const goal=duties.join('，')+'，给出周六上午 48 人参观的入场建议。';
const assignments=duties.map((quote,i)=>({agent:'A'+(i+1),quote,
  instruction:quote+'。核对周六场次，标明依据信息和需要进一步确认的条件。'}));
const table=['| 班次 | 到站 | 发车 | 座位 | 站台 | 到馆 | 入口 | 步行 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...Array.from({length:48},(_,i)=>'| 展馆专线 '+(i+1)+' | 城北站 | 08:20 | 50 人 | 三号站台 | 08:45 | 北侧检票口 | 3 分钟 |')].join('\n');
const answers=['周六 09:00 开馆，09:15 起可团体入场。详见[场次原表](calendar.html)。',
  '每人 30 元，48 人合计 1,440 元。','接驳车最早 08:45 抵达。\n\n'+table,'同一场次最多 60 人，可再容纳 12 人。'];
const answer='建议选择 **周六 09:15 的团体场次**。48 人共需 1,440 元，场馆还剩 12 个名额。\n\n'+
  '## 到达安排\n\n08:20 从城北站乘车，08:45 抵达。由北侧检票口步行 3 分钟，09:00 开馆后集合。\n\n'+
  '## 费用核对\n\n| 项目 | 单价 | 人数 | 合计 |\n| --- | ---: | ---: | ---: |\n| 团体票 | 30 元 | 48 | 1,440 元 |';
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
await withIsolatedPage({viewport:{width:1440,height:890},locale:'zh-CN',reducedMotion:'no-preference'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  page.setDefaultTimeout(15000);
  await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount:4,decisionPlan:{assignments}});
  await page.goto(base);
  const drawer=page.locator('dialog.qps-task-drawer');
  const sources=drawer.getByRole('tablist',{name:'结果来源'});
  const panel=drawer.locator('.qps-source-content');
  const source=i=>sources.getByRole('tab').nth(i);
  const body=drawer.locator('.qps-task-drawer-body');
  const capture=async name=>drawer.screenshot({path:output+'/'+name+'.png',animations:'disabled'});
  const mouse=async i=>{
    const box=await source(i).boundingBox();
    assert(box);
    await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    await source(i).and(sources.locator('[aria-selected=true]')).waitFor();
  };
  const fit=async width=>{
    await page.setViewportSize({width,height:width<600?660:890});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const bad=await drawer.evaluate(d=>{
      const errors=[];
      for(const el of d.querySelectorAll('.qps-task-location,.qps-task-drawer-body,.qps-sources,.qps-source-content,.qps-source-list,.qps-source-content header')){
        if(el.scrollWidth>el.clientWidth+1)errors.push([el.className,el.scrollWidth,el.clientWidth]);
      }
      for(const el of d.querySelectorAll('.qps-source-list button,.qd-team-meta button,.qps-sources .qps-read-wide')){
        const b=el.getBoundingClientRect();
        if(b.left<0||b.right>innerWidth+1||b.width<24||b.height<24||
          !el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)))errors.push([el.title,b.toJSON()]);
      }
      return errors;
    });
    assert.deepEqual(bad,[],'layout at '+width+'px '+JSON.stringify(bad));
  };
  try{
    await btn(page.getByRole('navigation',{name:'主导航'}),'帮你管').click({timeout:60000});
    await btn(page,'打开项目：'+projectName).click();
    await btn(page.getByRole('main',{name:'项目空间'}),'添加第一项任务').click();
    const create=page.getByRole('dialog',{name:'新建任务'});
    await create.getByLabel('任务名称').fill(goal);
    await btn(create,'创建并执行').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===4);
    for(const i of [1,3,0,2])await page.evaluate(([i,t])=>window.completePart(i,t),[i,answers[i]]);
    await page.waitForFunction(()=>window.noteDispatchCalls.length===5);
    await page.evaluate(t=>window.completePart(4,t),answer);
    await panel.getByText(/团体场次/).first().waitFor();
    assert.equal(await sources.getByRole('tab').count(),5);
    assert.equal(await panel.locator('table').count(),1);
    await btn(drawer,'确认并完成').waitFor();
    await page.evaluate(()=>{
      const old=Element.prototype.animate;
      window.entrances=[];
      Element.prototype.animate=function(...args){
        const animation=old.apply(this,args);
        if(this.classList.contains('qps-source-content'))window.entrances.push(args[0]);
        return animation;
      };
    });
    for(const width of [1440,1024,768,520,390,320]){
      await fit(width);
      if(width===1440)assert.equal(await panel.locator('.qps-report-outline').count(),0);
      if([1440,320].includes(width))await capture('summary-'+width);
    }
    await mouse(3);
    await panel.getByText(/最早 08:45/).waitFor();
    await fit(320);
    assert.equal(await panel.locator('tbody tr').count(),48);
    assert.equal(await btn(drawer,'确认并完成').count(),0);
    assert.equal(await page.evaluate(()=>window.entrances.length),1);
    await capture('table-320');
    await body.evaluate(e=>{e.scrollTop=670;});
    const at=await body.evaluate(e=>e.scrollTop);
    assert(at>=650);
    await mouse(2);
    assert.equal(await body.evaluate(e=>e.scrollTop),0);
    await panel.getByText(/每人 30/).waitFor();
    await page.keyboard.press('ArrowRight');
    await panel.getByText(/最早 08:45/).waitFor();
    assert(Math.abs(at-await body.evaluate(e=>e.scrollTop))<2);
    await mouse(4);
    await panel.getByText(/最多 60/).waitFor();
    await fit(1440);
    await capture('capacity');
    await page.emulateMedia({reducedMotion:'reduce'});
    const prior=await page.evaluate(()=>window.entrances.length);
    await mouse(1);
    await panel.getByText(/09:00 开馆/).first().waitFor();
    await panel.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await page.evaluate(()=>window.entrances.length),prior);
    await page.evaluate(async()=>{
      const s=await window.noteDispatchStore.load();
      const g=Object.values(s.tasks).find(t=>t.parallel).parallel;
      const run=s.sessions[g.members[0].sessionId].runtime.runId;
      window.quandeckDesktop.previewRunAttachment=async (id,path)=>{
        if(id!==run || path!=='calendar.html')throw Error('Incorrect node attachment');
        const html='<html><body><h1>周六场次</h1><p id="start">团体 09:15</p></body></html>';
        return {kind:'html',name:path,path,html,size:html.length};
      };
    });
    await panel.getByRole('button',{name:/预览附件/}).click();
    const viewer=page.locator('dialog.qd-inline-attachment-dialog');
    assert.equal(await viewer.frameLocator('iframe.qd-html-document').locator('#start').textContent(),'团体 09:15');
    await page.keyboard.press('Escape');
    await viewer.waitFor({state:'hidden'});
    await mouse(0);
    await btn(drawer,'确认并完成').waitFor();
    assert.equal(await panel.getByRole('button',{name:/预览附件/}).count(),0);
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),5);
    const follow=async text=>{
      await drawer.getByRole('tab',{name:'进展记录'}).click();
      const q=drawer.getByLabel('记录进展或补充任务要求');
      await q.fill(text);
      await q.press('Enter');
      await drawer.getByRole('region',{name:'本轮执行'}).waitFor();
      assert.doesNotMatch(await drawer.innerText(),/正在汇总/);
    };
    await follow('如果只有 40 人，费用是多少？');
    await page.evaluate(()=>window.completePart(4,'40 人票款共 1,200 元。'));
    await drawer.locator('.qps-answer').getByText(/40 人票款共 1,200 元/).waitFor();
    assert.equal(await sources.count(),0,'a later public reply cannot inherit the previous node sources');
    await btn(drawer,'确认并完成').waitFor();
    await btn(drawer,'上一轮回复').click();
    await panel.getByText(/48 人共需 1,440/).waitFor();
    assert.equal(await btn(drawer,'确认并完成').count(),0);
    await follow('如果是 30 人呢？');
    await drawer.getByRole('tab',{name:/任务成果/}).click();
    await mouse(2);
    await panel.getByText(/每人 30/).waitFor();
    await page.evaluate(()=>window.completePart(4,'30 人票款共 900 元。'));
    await drawer.getByLabel('选择回复轮次').locator('option').filter({hasText:'第 3 轮'}).waitFor({state:'attached'});
    await panel.getByText(/每人 30/).waitFor();
    assert.equal(await btn(drawer,'确认并完成').count(),0,'late response must not retarget a reader');
    await btn(drawer,'最新 · 第 3 轮').click();
    await drawer.locator('.qps-answer').getByText(/30 人票款共 900 元/).waitFor();
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),5);
    assert.equal(await page.evaluate(()=>window.masterRuns.length),1);
    await capture('follow-up');
    assert.deepEqual(errors,[]);
    console.log('PASS four sources, out-of-order replies, attachment identity, layout, motion, scroll restoration and later master turns');
  }catch(error){
    console.error(errors,(await page.locator('body').innerText()).slice(-360));
    await page.screenshot({path:output+'/error.png'});
    throw error;
  }
});
