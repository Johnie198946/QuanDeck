import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const store='quandeck.personal-knowledge.v1',title='海湾散步十二日';
await withIsolatedPage({viewport:{width:1440,height:870},reducedMotion:'reduce',locale:'zh-CN'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],store);
  const screenshot=async name=>{
    if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'});
  };
  await page.goto(origin,{timeout:60000});
  await page.locator('.qds-start.compact').waitFor({timeout:45000});
  await page.evaluate(async({store,title})=>{
    const {newStudio}=await import('/src/data/studioStore.ts');
    const {newTripItem,newTripDay}=await import('/src/data/tripPlan.ts');
    const at='2030-01-01T12:00:00.000Z';
    const studio={...newStudio(title,true),trip:{destination:'海湾',when:'四月',companions:'',days:12,start:'2031-04-02'}};
    const projectTripPlan={title,revision:1,ideas:[],schedule:{automaticIds:[],heldIdeaIds:[],dayCount:12,startDate:'2031-04-02'},
      days:Array.from({length:12},(_,i)=>({...newTripDay(i===9?'慢游旧港':''),items:[
        {...newTripItem('沿岸步道 '+(i+1)),body:'从小路走到海边',visitTime:{start:'09:00',minutes:45}},
        {...newTripItem('海边茶室 '+(i+1)),body:'留些时间看潮水',visitTime:{start:'14:00',minutes:60}},
      ]}))};
    const note={id:'trip-walk',title,body:studio.seed,revision:1,createdAt:at,updatedAt:at,studio,projectTripPlan,attachments:[],history:[],expansions:[]};
    localStorage.setItem(store,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{store,title});
  const enter=async()=>{
    await page.reload({timeout:60000});
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    await button(title).first().click();
  };
  await enter();
  const agenda=page.getByRole('group',{name:'选择行程日期'});
  await button('第 10 天',agenda).press('Enter');
  await agenda.locator('[aria-pressed=true]').filter({hasText:'第 10 天'}).waitFor();
  await button('生成文档').click();
  await button('生成可编辑文档').click();
  const jumps=page.locator('.qds-doc .qds-jumps');
  const chapter=number=>page.locator('.qds-chapter').nth(number-1);
  const onDay=number=>jumps.locator('[aria-pressed=true]').filter({hasText:'第 '+number+' 天'}).waitFor();
  await chapter(1).waitFor();
  const saved=await read();
  await screenshot('generated');
  await onDay(1);
  assert.equal(await jumps.getAttribute('role'),'group');
  await page.setViewportSize({width:390,height:730});
  const next=button('查看更晚的日期',jumps);
  await next.waitFor();
  await next.press('Enter');
  await onDay(1);
  const chosen=button('第 10 天',jumps);
  await chosen.press('Enter');
  await onDay(10);
  await page.waitForFunction(()=>{
    const chapter=document.querySelectorAll('.qds-chapter')[9];
    const box=chapter.closest('.qds-scroll').getBoundingClientRect();
    return chapter.getBoundingClientRect().top<box.top+150;
  });
  const visible=async n=>chapter(n).evaluate(el=>{
    const parent=el.closest('.qds-scroll');
    const paper=parent.getBoundingClientRect();
    const bar=parent.querySelector('.qds-shelf').getBoundingClientRect();
    const dates=parent.querySelector('.qds-jumps').getBoundingClientRect();
    const title=el.querySelector('h2').getBoundingClientRect();
    return {gap:Math.round(bar.top-paper.top),overlap:bar.bottom>dates.top+1,
      titleVisible:title.top>=dates.bottom-1&&title.bottom<=paper.bottom};
  });
  const aligned={gap:0,overlap:false,titleVisible:true};
  await screenshot('chapter-ten');
  assert.deepEqual(await visible(10),aligned);
  await tab('行程');
  await button('第 10 天',agenda).and(page.locator('[aria-pressed=true]')).waitFor();
  await tab('正文');
  await onDay(10);
  await chapter(4).evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  await onDay(4);
  assert.deepEqual(await visible(4),aligned);
  await page.locator('.qds-doc').evaluate(el=>{el.closest('.qds-scroll').scrollTop=0});
  await onDay(1);
  assert(await jumps.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await screenshot('narrow');
  await page.setViewportSize({width:320,height:660});
  await button('编辑工具').click();
  await button('第 7 天',jumps).press('Space');
  await onDay(7);
  await page.waitForFunction(()=>{
    const chapter=document.querySelectorAll('.qds-chapter')[6];
    return chapter.getBoundingClientRect().top<chapter.closest('.qds-scroll').getBoundingClientRect().top+250;
  });
  await screenshot('narrow-editing');
  assert.deepEqual(await visible(7),aligned);
  const after=await read();
  assert.deepEqual(after.projectTripPlan,saved.projectTripPlan);
  assert.equal(after.body,saved.body);
  assert.equal(after.revision,saved.revision);
  await page.setViewportSize({width:1440,height:870});
  await enter();
  await onDay(1);
  assert.deepEqual((await read()).projectTripPlan,saved.projectTripPlan);
  const field=name=>page.getByRole('textbox',{name,exact:true});
  const lead=field('行程导语'),dayTitle=field('第 1 天标题');
  const beforeEdit=await read();
  assert.doesNotMatch(beforeEdit.body,/添加小标题|写一段行程导语/);
  await lead.fill('这句话不要保存');
  await lead.press('Escape');
  assert.equal(await lead.innerText(),'');
  assert.equal((await read()).revision,beforeEdit.revision);
  const preface='每天留一点时间看潮水。',subject='沿岸散步';
  await lead.fill(preface);
  await lead.press('Control+Enter');
  await page.waitForFunction(([k,v])=>JSON.parse(localStorage.getItem(k)).notes[0].projectTripPlan.preface===v,[store,preface]);
  await dayTitle.fill(subject);
  await dayTitle.press('Enter');
  await page.waitForFunction(([k,v])=>JSON.parse(localStorage.getItem(k)).notes[0].projectTripPlan.days[0].title===v,[store,subject]);
  await dayTitle.fill('取消修改');
  await dayTitle.press('Escape');
  assert.equal(await dayTitle.innerText(),subject);
  await enter();
  await onDay(1);
  assert.equal(await lead.innerText(),preface);
  assert.equal(await dayTitle.innerText(),subject);
  const edited=await read();
  assert(edited.body.includes(preface)&&edited.body.includes(subject));
  assert.doesNotMatch(edited.body,/取消修改|不要保存|添加小标题|写一段行程导语/);
  assert.deepEqual(edited.projectTripPlan.days.slice(1),saved.projectTripPlan.days.slice(1));
  assert.deepEqual(edited.projectTripPlan.days[0].items,saved.projectTripPlan.days[0].items);
  await screenshot('after-editing');
  assert.deepEqual(errors,[]);
  console.log('PASS document dates, overflow, keyboard jumps, navigation, editing, cancellation and reopen');
});
