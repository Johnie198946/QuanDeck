import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1', title='春季开放日';
const lines=['确认展厅布置和参观路线','核对每组志愿者的人数，确认接待流程、讲解内容和演示设备的借用安排','发送活动邀请'];
const summary='场地已确认，等设计组发新版平面图。';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);

await withIsolatedPage({viewport:{width:1440,height:840},locale:'zh-CN',timezoneId:'Asia/Shanghai',
  reducedMotion:'no-preference',serviceWorkers:'block'},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const shot=async name=>{
    if(!out)return;
    await mkdir(out,{recursive:true});
    await page.screenshot({path:out+'/'+name+'.png'});
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  const tab=name=>page.getByRole('tab',{name,exact:true});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const list=page.getByRole('region',{name:'本篇日程'});
  const rows=list.locator('.qn-work-slot');
  const row=rows.filter({has:button(lines[0])});
  const check=row.getByRole('checkbox');
  const halo=page.locator('.noteHalo');
  const frame=()=>halo.evaluate(c=>c.toDataURL());
  const settle=()=>page.waitForFunction(()=>!document.querySelector('.qn-agenda [data-check-motion]'));
  const open=async()=>{
    await page.reload();
    await button('帮你记').first().click();
    await button(title).first().click();
    await tab('批注与任务').click();
    await list.waitFor();
  };
  page.setDefaultTimeout(12000);
  try{
    await page.goto(url);
    await button('帮你记').first().waitFor({timeout:60000});
    await page.evaluate(({key,title,lines,summary})=>{
      const now=new Date(), at=now.toISOString();
      const due=(i,h,m)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+i,h,m).toISOString();
      const note={id:'exhibition',title,body:lines.join('\n\n'),revision:1,createdAt:at,updatedAt:at,
        attachments:[],history:[],expansions:[],studio:{kind:'note',seed:title,manual:true,fromExisting:true,
          clips:[],turns:[],favorites:[],work:{refs:[]}},
        todos:lines.map((text,i)=>({id:'day-'+i,lineIndex:i*2,text,createdAt:at,dayEnd:i===1,
          dueAt:[due(0,11,34),due(1,0,0),due(2,9,30)][i],
          ...(i===0?{progress:[{id:'first',at,text:summary}]}:{}),...(i===2?{completedAt:at}:{})}))};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,title,lines,summary});
    await open();
    const initial=await read();
    assert.equal(await rows.count(),3);
    assert.match(await row.innerText(),/11:34/);
    assert.match(await rows.nth(1).innerText(),/24:00/);
    assert.equal(await row.getByText(summary).count(),1);
    assert.deepEqual(await list.locator('.qn-work-log-open').evaluateAll(buttons=>buttons.map(b=>b.dataset.tone)),['active','neutral','success']);
    assert.equal(await check.isChecked(),false);
    assert.equal(await list.locator('[data-check-motion]').count(),0);
    const resize=page.getByRole('separator',{name:'调整对话宽度'});
    await shot('agenda');
    await tab('对话').click();
    await halo.waitFor();
    const panel=page.getByRole('tabpanel',{name:'对话'});
    assert.equal(await panel.getByRole('button').count(),0);
    assert.equal(await halo.getAttribute('aria-hidden'),'true');
    assert.equal(await panel.getByRole('status').count(),0);
    assert.equal(await panel.getByText('想从哪一段聊起？').count(),1);
    await page.waitForFunction(()=>{
      const c=document.querySelector('.noteHalo');
      const pixels=c?.getContext('2d').getImageData(0,0,c.width,c.height).data;
      // Both sides of the desaturated blue-to-violet gradient must be drawn.
      return pixels?.some((a,i)=>i%4===3&&a>85&&pixels[i-1]>pixels[i-3]+42&&pixels[i-2]>pixels[i-3]+10)
        &&pixels.some((a,i)=>i%4===3&&a>85&&pixels[i-1]>pixels[i-2]+35&&pixels[i-3]>pixels[i-2]+7);
    });
    const first=await frame();
    await page.waitForFunction(data=>{
      const canvas=document.querySelector('.noteHalo');
      return canvas&&canvas.toDataURL()!==data;
    },first);
    await shot('chat');
    await page.emulateMedia({reducedMotion:'reduce'});
    const still=async()=>{
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const image=await frame();
      await page.waitForFunction(start=>performance.now()-start>=180,await page.evaluate(()=>performance.now()));
      assert.ok(await frame()===image,'reduced motion keeps a still drawing');
    };
    await still();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
    await still();
    await page.evaluate(()=>delete document.documentElement.dataset.motion);
    await tab('批注与任务').click();
    await halo.waitFor({state:'detached'});
    assert.deepEqual((await read()).todos,initial.todos);
    await check.press('Space');
    await row.and(page.locator('[data-check-motion=complete]')).waitFor();
    assert.ok(await check.isChecked());
    assert.ok((await read()).todos[0].completedAt);
    await settle();
    assert.equal(await rows.last().getByRole('button',{name:lines[0],exact:true}).count(),1);
    await row.getByRole('button',{name:'记结果 · '+lines[0]}).waitFor();
    await row.getByRole('button',{name:lines[0],exact:true}).click({trial:true});
    await shot('completed');
    await check.click();
    await row.and(page.locator('[data-check-motion=reopen]')).waitFor();
    await settle();
    assert.equal(await check.isChecked(),false);
    assert.equal(await rows.first().getByRole('button',{name:lines[0],exact:true}).count(),1);
    assert.deepEqual((await read()).todos,initial.todos);
    await button('隐藏已完成').click();
    assert.equal(await rows.count(),2);
    await button('显示已完成').click();
    assert.equal(await rows.count(),3);
    await page.emulateMedia({reducedMotion:'reduce'});
    for(let i=0;i<6;i++)await resize.press('ArrowLeft');
    const overflow=await list.locator('button,.qn-work-slot,.qn-work-log-line').evaluateAll(nodes=>
      nodes.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className));
    assert.deepEqual(overflow,[]);
    await shot('compact');
    await check.click();
    await row.and(page.locator('[data-checked=true]')).waitFor();
    assert.equal(await row.getAttribute('data-check-motion'),null);
    await open();
    assert.ok(await check.isChecked());
    assert.equal((await read()).body,initial.body);
    assert.deepEqual((await read()).todos[0].progress,initial.todos[0].progress);
    assert.deepEqual(errors,[]);
    console.log('PASS moving and still halo, tabs, narrow layout, day end, completion and reopen, filtering and persistence');
  }catch(error){
    await shot('failure');
    console.error(errors);
    throw error;
  }
});
