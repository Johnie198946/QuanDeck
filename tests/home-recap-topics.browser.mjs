import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';
import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const day='2027-03-10';
const at=day+'T03:00:00.000Z';
const row=(id,module,title)=>({id,title,at,details:[title],sources:[{ref:'entry:'+id,at,title,module}]});
const data={date:day,rows:[
 row('fan','home','青桐馆消防联调'),
 row('docs','notes','修改每日汇总说明'),
 row('regression','projects','星舟回归测试'),
 row('retest','projects','复测星舟首屏'),
 row('stay','notes','核算住宿'),
 row('transfer','notes','接驳费用'),
 row('new','ideas','展览方案'),
],brief:{topics:[
 {title:'松风行程',summary:'住宿预算测算剩余80元，3人接驳费合计126元。',highlight:'接驳费合计126元',kind:'result',rowIds:['stay','transfer']},
 {title:'青桐馆消防联调',summary:'已复测8台风机，2台待换线。',highlight:'已复测8台风机',kind:'work',rowIds:['fan']},
 {title:'星舟客户端开发',summary:'回归12项通过9项，2项为缓存问题，1项原因待查。排查结论已提交，等待验收。',highlight:'等待验收',kind:'pending',rowIds:['regression','retest']},
 {title:'TokenOps 材料更新',summary:'日用量说明已改成按团队汇总，费用截图待替换。',highlight:'费用截图待替换',kind:'pending',rowIds:['docs']},
 {title:'城市展览',summary:'拟好展陈方案，等待主办方回复。',highlight:'等待主办方回复',kind:'pending',rowIds:['new']},
]}};
const review={start:day,usage:{},reports:{},days:{[day]:data}};
await withBrowser(async newPage=>{
 const page=await newPage({timezoneId:'Asia/Shanghai',locale:'zh-CN',viewport:{width:1512,height:940},deviceScaleFactor:2});
page.setDefaultTimeout(7500);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 await page.clock.setFixedTime(new Date('2027-03-11T08:00:00+08:00'));
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 await seedNoteAgentSession(page,{activityReview:review});
 await page.addInitScript(()=>{
    const key='quandeck.personal-knowledge.v1';
    const lib=JSON.parse(localStorage.getItem(key));
    const at='2027-03-11T02:00:00Z';
    lib.notes[0].todos=[{id:'test',lineIndex:0,text:lib.notes[0].body,dueAt:at,createdAt:at}];
    localStorage.setItem(key,JSON.stringify(lib));
    window.quandeckDesktop.recordActivityUsage=async()=>{};
    window.quandeckDesktop.resumeActivityReview=async()=>{};
 });
 await page.goto(origin);
 // A cold dev server can attach the summary button behind the launch screen.
 // Keep startup separate from the interaction timeout and test a real click.
 await page.locator('.qd-launch').waitFor({state:'detached',timeout:20000});
 await page.getByRole('button',{name:/昨日总结$/}).click();
 const region=page.getByRole('region',{name:'每日总结',exact:true});
 const topics=region.locator('.qh-recap-topic');
 await topics.first().waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const all=data.brief.topics;
 assert.equal(await topics.count(),Math.min(4,all.length));
 for(const [width,height] of [[1512,940],[1440,900],[1366,768],[1280,800],[1100,760],[1024,720],[920,820],[760,896],[480,790],[390,844],[320,720]]){
  await page.setViewportSize({width,height});
  await region.scrollIntoViewIfNeeded();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const metrics=await region.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   const overflow=[el,...el.querySelectorAll('.qh-recap-topic,.qh-recap-figure,.qh-recap-reading,.qh-recap-topics,.qh-recap-body,.qh-recap-overview,.qd-answer-content')].filter(e=>e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1).map(e=>[e.className,e.scrollWidth,e.clientWidth,e.scrollHeight,e.clientHeight]);
   const highlights=Array.from(el.querySelectorAll('strong[data-answer-highlight]'));
   const split=highlights.filter(e=>e.getClientRects().length>1).map(e=>e.textContent);
   return {width:rect.width,height:rect.height,overflow,split,mark:highlights.map(e=>e.textContent)};
  });
  console.log(width,metrics.width,metrics.height,'overflow',metrics.overflow,'split',metrics.split);
  assert.deepEqual(metrics.mark,all.slice(0,4).map(t=>t.highlight));
  assert.deepEqual(metrics.overflow,[]);assert.deepEqual(metrics.split,[]);
  if(width<=600){
    const more=region.getByRole('button',{name:'再看 1 个主题'});
    await more.evaluate(button=>button.scrollIntoView({block:'end',behavior:'instant'}));
    assert(await more.evaluate(button=>{
      const {x,y,width,height}=button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x+width/2,y+height/2));
    }),'the bottom navigation must not cover the last topic action at '+width);
  }
 }
 const more=region.getByRole('button',{name:'再看 1 个主题'});
 await more.click();
 assert.equal(await topics.count(),all.length);
 for(let i=0;i<all.length;i++){
  const topic=topics.nth(i);
  assert.equal((await topic.textContent()).trim(),all[i].title+all[i].summary);
  const rows=all[i].rowIds.map(id=>data.rows.find(row=>row.id===id));
  await topic.focus();
  await page.keyboard.press('Enter');
  const close=region.getByRole('button',{name:'返回概述',exact:true});
  await close.waitFor();
  const visible=await region.locator('.qh-recap-title').allTextContents();
  assert.deepEqual(visible.sort(),rows.map(row=>row.title).sort());
  await page.keyboard.press('Escape');
  await topic.waitFor();assert.ok(await topic.evaluate(el=>document.activeElement===el));
  console.log('opened + returned',all[i].title,rows.length);
 }
 await region.getByRole('button',{name:'收起更多主题'}).click();
 assert.equal(await topics.count(),4);
 await region.getByRole('group',{name:'工作分布色块'}).getByRole('button',{name:/青桐馆/}).click();
 assert.deepEqual(await region.locator('.qh-recap-title').allTextContents(),['青桐馆消防联调']);
 await region.getByRole('button',{name:'返回概述'}).click();
 await region.locator('.qh-recap-count').click();
 assert.equal(await region.locator('.qh-recap-title').count(),data.rows.length);
 await page.keyboard.press('Escape');
 // A flex item can wrap its digits without ever overflowing its box.
 // Check text fragments and containment on both sides of the column switch.
 for(const total of [99,142,1000]){
  await page.evaluate(async count=>{
   const host=window.quandeckDesktop;
   const review=structuredClone(await host.readActivityReview());
   host.readActivityReview=async()=>review;
   const archive=Object.values(review.days)[0];
   while(archive.rows.length<count){
    const id='trip-'+archive.rows.length;
    const copy=structuredClone(archive.rows.find(r=>r.id==='stay'));
    copy.id=id;
    copy.sources[0].ref='entry:'+id;
    archive.rows.push(copy);
    archive.brief.topics[0].rowIds.push(id);
   }
   window.dispatchEvent(new Event('fixture-activity-change'));
  },total);
  const count=region.locator('.qh-recap-count');
  await count.getByText(String(total),{exact:true}).waitFor();
  for(const width of [1512,1440,1366,1280,1100,1080,1072,920,480,390,320]){
   await page.setViewportSize({width,height:900});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   const result=await count.evaluate(el=>{
    const figure=el.parentElement.getBoundingClientRect();
    return [...el.querySelectorAll('strong,span')].map(node=>{
     const range=document.createRange();
     range.selectNodeContents(node);
     const box=range.getBoundingClientRect();
     return {parts:range.getClientRects().length,inside:box.left>=figure.left && box.right<=figure.right};
    });
   });
   assert.deepEqual(result,[{parts:1,inside:true},{parts:1,inside:true}],total+' items at '+width+'px');
  }
 }
 assert.deepEqual(errors,[]);
});
