import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

import {openIdeaCanvas} from './fixtures/workspace-ready.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/step-sort';
const frames=path.join(out,'frames');
await mkdir(frames,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:1050},deviceScaleFactor:2},async page=>{
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const btn=name=>page.getByRole('button',{name,exact:true});
  const field=index=>page.getByRole('textbox',{name:'步骤 '+index,exact:true});
  const grip=index=>btn('拖动步骤 '+index);
  const rows=page.locator('.qd-method-step');
  const values=['搜索附近住宿','核对温泉与早餐\n记录设施来源与对应房型','生成酒店清单'];
  const storage='quandeck.personal-knowledge.v1';
  const positions=()=>rows.evaluateAll(items=>items.map(el=>{
    const {top,bottom,height,left,width}=el.getBoundingClientRect();
    return {top,bottom,height,left,width,body:el.querySelector('textarea').value};
  }));
  const rect=async locator=>{const b=await locator.boundingBox();assert(b);return b;};
  const order=()=>rows.locator('textarea').evaluateAll(inputs=>inputs.map(input=>input.value));
  const stored=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).inspirationCanvas.nodes.find(n=>n.noteId==='qa-method').methodCall.steps,storage);
  const font=locator=>locator.evaluate(el=>{const s=getComputedStyle(el);return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight]});
  const center=async locator=>{const b=await rect(locator);return {x:b.x+b.width/2,y:b.y+b.height/2};};
  async function open() {
    await openIdeaCanvas(page);
    await btn('画布方法「核实候选酒店」').click();
    await grip(1).waitFor();
  }
  async function resize() {
    const b=await rect(field(2));
    await page.mouse.move(b.x+b.width-4,b.y+b.height-4);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width-4,b.y+b.height+24,{steps:6});
    await page.mouse.up();
  }
  async function dropAcross(start,end) {
    const r=await positions(), from=await center(grip(start+1));
    const distance=start<end?r[end].bottom-r[start].bottom:r[end].top-r[start].top;
    await page.mouse.move(from.x,from.y);await page.mouse.down();
    await page.mouse.move(from.x,from.y+distance,{steps:12});await page.mouse.up();
  }
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4717');
  await page.evaluate(({storage,first})=>{
    const node={noteId:'qa-method',x:40,y:20,idea:{origin:'manual',title:'核实候选酒店',detail:''},
      methodCall:{tool:'custom',query:'',steps:[first],origin:'',destination:'',output:'候选住宿清单'}};
    localStorage.setItem(storage,JSON.stringify({schema:1,notes:[],decisions:[],inspirationCanvas:{nodes:[node],links:[]}}));
  },{storage,first:values[0]});
  await open();
  for(let i=1;i<values.length;i++){await btn('添加步骤').click();await field(i+1).fill(values[i]);}
  await resize();
  const panel=page.getByRole('group',{name:'执行步骤',exact:true});
  await panel.scrollIntoViewIfNeeded();
  const rowBefore=await positions();
  assert(rowBefore[1].height>rowBefore[0].height+12,'The native textarea resize must produce unequal row heights');
  assert.deepEqual(await font(panel.getByText('执行步骤',{exact:true})),await font(page.getByRole('combobox',{name:'查询工具'}).locator('..')));
  const inputFont=await font(field(1));
  assert.deepEqual(inputFont,await font(page.getByRole('textbox',{name:'需要取得',exact:true})));
  const gripStyle=await grip(1).evaluate(el=>{const s=getComputedStyle(el);return {border:s.borderTopWidth,base:s.backgroundColor,touch:s.touchAction};});
  assert.equal(gripStyle.border,'0px');assert.equal(gripStyle.base,'rgba(0, 0, 0, 0)');
  const crop=await rect(panel);
  const clip={x:Math.floor(crop.x-7),y:Math.floor(crop.y-4),width:Math.ceil(crop.width+14),height:Math.ceil(crop.height+8)};
  const shot=name=>page.screenshot({path:path.join(frames,name+'.png'),clip});
  const handle=await center(grip(1));
  await page.mouse.move(handle.x,handle.y);await shot('00');
  await page.mouse.down();
  const distance=rowBefore[2].bottom-rowBefore[0].bottom;
  let during;
  for(let i=1;i<=8;i++){
    await page.mouse.move(handle.x,handle.y+distance*i/8,{steps:4});
    await shot(String(i).padStart(2,'0'));
    if(i===6){
      during=await positions();
      assert(Math.abs(during[0].top-rowBefore[0].top-distance*i/8)<4,'Whole card follows pointer');
      assert(during[1].top<rowBefore[1].top-20,'Neighbor makes room before release');
      assert(Math.abs(during[0].height-rowBefore[0].height)<0.5);
      assert.deepEqual(await stored(),values,'Pointer preview must not commit intermediate orders');
    }
  }
  await page.mouse.up();await shot('09');
  assert.deepEqual(await order(),[values[1],values[2],values[0]]);
  assert.deepEqual(await stored(),await order());
  assert(Math.abs((await positions())[0].height-rowBefore[1].height)<0.5,'Tall row retains its own textarea height after moving');
  const saved=await order();
  await grip(1).hover();
  const a=await center(grip(1));await page.mouse.down();
  await page.mouse.move(a.x,a.y+75,{steps:6});
  await panel.locator('[data-sorting=true]').waitFor();
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.deepEqual(await order(),saved);assert.deepEqual(await stored(),saved);
  await page.reload();await open();
  assert.deepEqual(await order(),saved);
  await grip(3).focus();await page.keyboard.press('ArrowUp');
  assert.deepEqual(await order(),[values[1],values[0],values[2]]);
  assert(await grip(2).evaluate(el=>el===document.activeElement),'Keyboard follows the moved step');
  await btn('下移步骤 2').click();assert.deepEqual(await order(),saved);
  await btn('缩小画布').click();
  await panel.scrollIntoViewIfNeeded();
  await dropAcross(2,0);assert.deepEqual(await order(),values);
  await field(1).fill('按入住日期搜索');assert.deepEqual(await order(),['按入住日期搜索',...values.slice(1)]);
  const report={pointer:true,neighbor:true,escape:true,reload:true,keyboard:true,at90Percent:true,textEditing:true,gripStyle,inputFont,rowBefore,during};
  assert.deepEqual(errors,[]);
  await writeFile(path.join(out,'step-sort-qa.json'),JSON.stringify(report,null,2));
  console.log('PASS whole-row pointer drag, live neighbor displacement, unequal heights, cancel, persisted order, keyboard, zoom, field typography and unboxed grip.');
});
