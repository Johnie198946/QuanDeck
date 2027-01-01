import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-answers';
const errors=[];
const quote='按刚才的航班，落地后怎么去市区？第一晚住在哪里？';
const answer=[
  '先去港湾站寄存行李，在海边吃早餐。第一晚住在车站附近，第二天换乘更方便。',
  '## 行程依据',
  '收藏的 **AB123** 计划于 3 月 6 日当地时间 **07:30** 抵达。这个方案尚未预订。',
  '## 接驳安排',
  '1. **07:30 落地**　取行李后前往车站。\n2. **机场快线**　前往港湾站，沿东出口步行到酒店。\n3. **寄存行李**　先和前台确认入住时间。',
  '## 住宿建议',
  '首选港湾站东侧，步行就能到海边，也不用拖着箱子换车。',
  '## 待核实',
  '出发前查看[列车时刻表](https://example.org/rail)和酒店入住政策。',
].join('\n\n');
const travelCards=[
  {kind:'places',title:'第一晚住宿参考',places:[{name:'港湾站东口花园酒店',description:'靠近港湾站东出口。',sourceUrl:'https://example.org/hotel'}]},
  {kind:'route',title:'机场至港湾站住宿路线',stops:[{id:'a',label:'海滨机场'},{id:'b',label:'港湾站'},{id:'c',label:'港湾站东口花园酒店'}],
    legs:[{from:'a',to:'b',mode:'rail',label:'机场快线'},{from:'b',to:'c',mode:'walking',label:'步行'}]},
];
const legacy='先整理资料。\n\n| 日期 | 项目 | 核对人 | 链接 | 备注 |\n|---|---|---|---|---|\n| 周一 | 交通 | 同行人 | [来源](https://example.org) | 见附件 |';
await withIsolatedPage({viewport:{width:1440,height:960},reducedMotion:'reduce'},async page=>{
  page.on('pageerror',e=>errors.push(e.message));
  await mkdir(out,{recursive:true});
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(({quote,answer,travelCards,legacy})=>{
    const at=new Date().toISOString(), body=quote+'\n\n行前准备';
    const note={id:'arrival',title:'海滨小城周末行',body,revision:1,updatedAt:at,createdAt:at,attachments:[],history:[],expansions:[
      {id:'transit',at,selection:{quote,offset:0},question:quote,answer,travelCards,sourceIds:[]},
      {id:'other',at,selection:{quote:'行前准备',offset:body.indexOf('行前准备')},question:'再列个清单',answer:legacy,sourceIds:[]},
    ]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{quote,answer,travelCards,legacy});
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'海滨小城周末行',exact:true}).click();
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const open=async id=>{
    await page.locator('.qn-comment-pin[data-comment-id="answer:'+id+'"]').click();
    await page.locator('[data-work-turn="answer:'+id+'"]').waitFor();
    await page.locator('.qn-work-result').getByRole('button',{name:'回答详情',exact:true}).click();
  };
  await open('transit');
  const panel=page.getByRole('dialog',{name:'选段回答'});
  await panel.getByRole('heading',{name:'接驳安排'}).waitFor();
  assert.equal(await panel.locator('h2[data-answer-section]').count(),4);
  assert.equal(await panel.getByText(quote,{exact:true}).count(),1);
  assert.equal(await panel.getByRole('listitem').filter({hasText:'寄存行李'}).count(),1);
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:960});
    const sheet=panel.locator('.qr-answer-panel-scroll');
    await panel.waitFor({state:'visible'});
    assert.ok(await panel.evaluate(el=>el.matches(':modal')&&!el.closest('[hidden],[inert]')&&
      el.getBoundingClientRect().width>=Math.min(310,window.innerWidth-24)));
    const travel=sheet.locator('.qnr-travel-content');
    await travel.locator('.qs-stay-explorer').waitFor();
    assert.equal(await travel.locator('.qs-stay-tile').count(),1);
    const geometry=await travel.evaluate(node=>{
      const {width}=node.getBoundingClientRect();
      return [...node.children].map(child=>{
        const rect=child.getBoundingClientRect();
        return {ratio:rect.width/width,y:rect.y,bottom:rect.bottom,prose:child.matches('.qd-answer-reading')};
      });
    });
    if(width!==320)await panel.screenshot({path:path.join(out,'drawer-'+width+'.png')});
    assert.equal(await travel.locator('.qs-stay-explorer').count(),1);
    assert.equal(await travel.locator('.qd-answer-reading').count(),1);
    assert.ok(geometry.length>=3);
    assert.ok(geometry.every((item,i)=>item.ratio>.94 && (!i||item.y>=geometry[i-1].bottom-1)),JSON.stringify(geometry));
    assert.equal(geometry.filter(item=>item.prose).length,1);
    assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await travel.locator('.qs-stay-explorer').scrollIntoViewIfNeeded();
    if(width!==320)await panel.screenshot({path:path.join(out,'drawer-cards-'+width+'.png')});
    await sheet.evaluate(el=>el.scrollTop=0);
  }
  await panel.getByRole('button',{name:'地图定位：港湾站东口花园酒店'}).press('Enter');
  await panel.waitFor({state:'hidden'});
  const place=page.getByRole('dialog',{name:'地点详情'});
  await place.locator('[data-context="map"]').waitFor();
  assert.ok(await place.evaluate(el=>el.matches(':modal')&&!el.closest('[hidden],[inert]')&&
    el.getBoundingClientRect().width>=innerWidth-40));
  assert.ok((await place.innerText()).includes('港湾站东口花园酒店'));
  await page.keyboard.press('Escape');
  await place.waitFor({state:'hidden'});
  await page.getByRole('tab',{name:'批注与任务',selected:true,exact:true}).waitFor();
  await page.locator('.qn-work-result').getByRole('button',{name:'回答详情',exact:true}).press('Enter');
  await panel.getByRole('heading',{name:'接驳安排'}).waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await page.setViewportSize({width:1440,height:960});
  await open('other');
  await page.setViewportSize({width:320,height:700});
  await panel.getByRole('region',{name:'回答表格'}).waitFor();
  assert.ok(await panel.locator('.qr-answer-panel-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await panel.getByRole('link',{name:'来源'}).getAttribute('href'),'https://example.org');
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('PASS saved travel answer, full-width place and route cards, legacy table, Escape, 1440/390/320px');
});
