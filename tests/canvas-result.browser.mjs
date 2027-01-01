import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

import {openIdeaCanvas} from './fixtures/workspace-ready.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/canvas-result';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:940}},async page=>{
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const key='quandeck.personal-knowledge.v1';
  const region=page.getByRole('region',{name:'运行结果',exact:true});
  const open=()=>openIdeaCanvas(page);
  const run=()=>page.getByRole('button',{name:'运行',exact:true}).click();
  const shot=name=>page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
  try {
    await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4829');
    await page.evaluate(k=>{
      localStorage.setItem(k,JSON.stringify({schema:1,notes:[],decisions:[],inspirationCanvas:{
        nodes:[{noteId:'data',x:35,y:40,displayTitle:'酒店资料',dataset:{sources:[]}},
          {noteId:'results',x:380,y:105,displayTitle:'筛选出的酒店',resultCard:{expectation:'列出符合条件的酒店'}}],
        links:[{from:'data',to:'results',id:'edge',label:'筛选',detail:'',reverseDetail:''}]}}));
    },key);
    await open();
    // Only the desktop transport is substituted. The real result persistence, selection, editor and navigation run below.
    await page.evaluate(async ()=>{
      const {mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
      const {canvasWorkflowPlan,saveCanvasWorkflowResults}=await import('/src/data/canvasWorkflow.ts');
      const storageKey='quandeck.personal-knowledge.v1';
      window.quandeckDesktop={...window.quandeckDesktop,readKnowledge:()=>localStorage.getItem(storageKey),
        compareKnowledge:(previous,next)=>{if(localStorage.getItem(storageKey)!==previous)return false; localStorage.setItem(storageKey,next); return true;},
        runCanvasWorkflow:async({boardId})=>{
        const result=await new Promise((resolve,reject)=>{window.returnFixture=resolve;window.rejectFixture=()=>reject(Error("Error invoking remote method 'canvas-workflow-run': Error: 连接超时，请重试。"));});
        let response;
        await mutateKnowledge(library=>{
          response=saveCanvasWorkflowResults(library,boardId,JSON.stringify(canvasWorkflowPlan(library,boardId)),[result]);
        });
        return response;
      }};
    });
    const sample={at:new Date().toISOString(),by:'workflow',sources:['node:data']};
    await run();
    await page.locator('.qd-canvas-result-preview').getByText('运行中',{exact:true}).waitFor();
    await page.evaluate(result=>window.returnFixture(result),{...sample,text:'请在酒店资料中添加酒店表格或链接。',status:'blocked',inputId:'data'});
    await region.getByText('待补资料',{exact:true}).waitFor();
    await shot('blocked');
    await region.getByRole('button',{name:'补充来源'}).click();
    await page.getByRole('region',{name:'展开卡片「酒店资料」'}).waitFor();
    await run();
    const filtered={conditions:['价格 ≤ 2000 元','带温泉','含早餐'],total:4,unknown:1,matched:2,
      pendingItems:[{name:'待核实酒店 C',facts:['早餐'],source:'node:data'}],items:[{name:'测试酒店 A',facts:['1,650 元','有温泉','含早餐'],source:'node:data'},{name:'测试酒店 B',facts:['2,000 元','有温泉','含早餐'],source:'node:data'}]};
    await page.evaluate(result=>window.returnFixture(result),{...sample,text:'本轮核实了两项。',status:'partial',filtered});
    await region.getByText('测试酒店 B').waitFor();
    await region.getByText('待核实 · 1').click();
    await region.getByText('待核实 · 早餐').waitFor();
    await region.getByText('待核实 · 1').click();
    await region.getByText('来源 · 1').click();
    await region.getByText('酒店资料',{exact:true}).last().waitFor();
    await shot('matched');
    await page.setViewportSize({width:390,height:844});
    await region.getByText('测试酒店 A').scrollIntoViewIfNeeded();
    assert(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot('narrow');
    await page.setViewportSize({width:1440,height:940});
    await run();
    await page.evaluate(()=>window.rejectFixture());
    await region.getByRole('alert').getByText('连接超时，请重试。').waitFor();
    assert(!/remote method/.test(await region.innerText()));
    await region.getByText('上次运行结果').click();
    await region.getByText('测试酒店 B').waitFor();
    await region.getByRole('button',{name:'重新运行'}).click();
    await page.evaluate(result=>window.returnFixture(result),{...sample,text:'缺少早餐信息。',status:'partial',filtered:{...filtered,total:1,matched:0,unknown:1,items:[]}});
    await region.getByText('待核实',{exact:true}).waitFor();
    await region.getByText('待核实 · 1').click();
    await region.getByText('待核实酒店 C').waitFor();
    await run();
    await page.evaluate(result=>window.returnFixture(result),{...sample,text:'已核对全部候选。',status:'empty',filtered:{...filtered,unknown:0,matched:0,items:[],pendingItems:[]}});
    await region.getByText('无符合项',{exact:true}).waitFor();
    assert.equal(await region.getByText('上次运行结果').count(),0);
    await shot('empty');
    await page.reload();
    await open();
    await page.getByRole('button',{name:'画布结果「筛选出的酒店」'}).click();
    await region.getByText('无符合项',{exact:true}).waitFor();
    // Old hotel deliveries can include a verbatim quote even when all platform verdicts remain unknown.
    async function showHotelEvidence(verdict) {
      await page.evaluate(async verdict=>{
        const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
        await mutateKnowledge(library=>{
          const card=library.inspirationCanvas.nodes.find(node=>node.noteId==='results').resultCard;
          card.result={at:new Date().toISOString(),by:'workflow',status:'complete',text:'平台核实',sources:[],hotelEvidence:[
            {platform:'booking',status:'unavailable',verdict:'unknown'},
            {platform:'agoda',status:'read',verdict,onsen:'A guest mentioned a signature hot spring'},
            {platform:'trip',status:'unconfirmed',verdict:'unknown'},
          ]};
        });
      },verdict);
    }
    await showHotelEvidence('unknown');
    await region.locator(':scope > header [data-state=pending]').waitFor();
    const quoted=region.locator('.qd-hotel-evidence details');
    await quoted.getByText('待核实 · 查看原文',{exact:true}).click();
    await quoted.locator('q').getByText('A guest mentioned a signature hot spring',{exact:true}).waitFor();
    await showHotelEvidence('excluded');
    await region.locator(':scope > header [data-state=partial]').waitFor();
    await region.getByText('不符合',{exact:true}).waitFor();
    await showHotelEvidence('matched');
    await region.getByText('符合 · 查看原文',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS: running, blocked target recovery, values and provenance, mobile wrapping, failed IPC with previous delivery, retry, empty and reload.');
  } catch (error) { console.error(errors, (await page.locator("body").innerText()).slice(-5000)); throw error; }
});
