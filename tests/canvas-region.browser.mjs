import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const output=process.env.QUANDECK_UI_OUTPUT || 'output/canvas-region';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const page=await browser.newPage({viewport:{width:1440,height:940}});
page.setDefaultTimeout(7000);
const btn=name=>page.getByRole('button',{name,exact:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const key='quandeck.personal-knowledge.v1';
try {
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4699');
  await page.evaluate(key=>{
    const method={tool:'custom',query:'核对价格',origin:'',destination:'',output:'列表'};
    const result={expectation:'只写核实信息',result:{by:'workflow',at:new Date().toISOString(),text:'先前结果',sources:[]}};
    const node=(noteId,x,title,data)=>({noteId,x,y:44,idea:{origin:'manual',title,detail:''},...data});
    const board={nodes:[node('out',40,'列表',{resultCard:result}),node('method',390,'核实',{methodCall:method}),
      node('unrelated',920,'另一结果',{resultCard:{expectation:'另一份交付'}})],
      links:[{id:'wire',from:'method',to:'out',label:'核实后写入',detail:'',reverseDetail:''}]};
    localStorage.setItem(key,JSON.stringify({schema:1,notes:[],decisions:[],inspirationCanvas:board}));
  },key);
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你想'}).click();
  await btn('框选范围').click();
  async function draw(x2,y2) {
    const a=await page.locator('.qd-logic-stage-world').boundingBox();
    await page.mouse.move(a.x-8,a.y+14);
    await page.mouse.down();
    await page.mouse.move(a.x+x2,a.y+y2,{steps:6});
    await page.mouse.up();
  }
  await draw(620,450); // rightmost card is clipped
  assert.equal(await btn('局部运行').count(),0);
  await draw(690,290); // both cards are complete, but their backward curve exits below the rectangle
  assert.equal(await btn('局部运行').count(),0);
  await draw(730,445);
  await btn('局部运行').waitFor();
  await page.screenshot({path:path.join(output,'complete-region.png'),animations:'disabled'});
  await page.evaluate(()=>{window.quandeckDesktop={runCanvasWorkflow:async input=>{window.scopedRequest=input;return {resultIds:[]};}};});
  await btn('局部运行').click();
  const request=await page.evaluate(()=>{delete window.quandeckDesktop;return window.scopedRequest;});
  assert.deepEqual(request,{boardId:'default',scope:{nodeIds:['out','method'],linkIds:['wire']}});
  await btn('画布结果「列表」').click();
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('ControlOrMeta+v');
  await btn('画布结果「列表 2」').waitFor();
  const board=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas,key);
  assert.equal(board.links.length,1);
  const clone=board.nodes.find(n=>n.idea.title==='列表 2');
  assert.deepEqual(clone.resultCard,{expectation:'只写核实信息'});
  assert.equal(board.nodes.find(n=>n.noteId==='out').resultCard.result.text,'先前结果');
  assert.deepEqual(errors,[]);
  console.log('PASS geometry (clipped card, escaping wire), scoped IPC, card keyboard copy/paste without stale results.');
} finally {await browser.close();}
