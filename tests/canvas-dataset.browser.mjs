import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {zipSync,strToU8} from '../desktop/app/node_modules/fflate/esm/index.mjs';

import {openIdeaCanvas} from './fixtures/workspace-ready.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/canvas/dataset-browser';
const key = 'quandeck.personal-knowledge.v1';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:960}},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(8000);
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const field=(name)=>page.getByLabel(name,{exact:true});
  const editor=field('数据集来源');
  const source=(name)=>editor.locator('details').filter({has:page.locator('summary').filter({hasText:name})});
  const entry=(kind)=>field('添加来源类型').selectOption(kind);
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes.find(n=>n.dataset)?.dataset.sources,key);
  async function openCanvas(){
    await openIdeaCanvas(page);
  }
  async function save() {
    await editor.getByRole('button',{name:'添加来源',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('select[aria-label="添加来源类型"]')?.value==='');
  }
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4944');
  await page.evaluate(k=>{
    const date = new Date().toISOString();
    localStorage.setItem(k,JSON.stringify({schema:1,decisions:[], notes:[{id:'note-fixture',title:'交通备注',
      body:'傍晚出发', revision:1, createdAt:date, updatedAt:date, attachments:[], expansions:[],history:[]}]}));
  },key);
  await openCanvas();
  await button('新建数据集').click();
  await field('读入结构化数据文件').setInputFiles({name:'stations.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from('起点\t终点\n大阪\t京都')});
  await source('TSV · stations.tsv').waitFor();

  await entry('text');
  await field('文本内容').fill('避开拥挤的时段');
  await save();
  await entry('link');
  await field('来源网址').fill('https://example.org/info');
  await save();
  await entry('note');
  await field('关联帮你记笔记').selectOption('note-fixture');
  await save();
  await entry('file');
  await field('上传图片或附件').setInputFiles([
    {name:'route.svg.txt', mimeType:'text/plain', buffer:Buffer.from('从大阪出发')},
    {name:'map.png', mimeType:'image/png', buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/VC/ZGAAAAAASUVORK5CYII=','base64')}
  ]);
  await source('map.png').waitFor();
  await page.reload();
  await openCanvas();
  await button('画布数据集「数据集」').click();
  assert.deepEqual((await read()).map(s=>s.kind),['structured','text','link','note','file','file']);
  const table=source('TSV · stations.tsv');
  assert.equal(await editor.locator('table').count(),0,'closed sources do not mount previews');
  await table.locator('summary').click();
  assert.equal(await table.getByRole('cell',{name:'京都'}).innerText(),'京都');
  const memo=source('避开拥挤');
  await memo.locator('summary').click();
  await memo.getByRole('button',{name:'编辑来源'}).click();
  await field('文本内容').fill('傍晚出发');
  await editor.getByRole('button',{name:'保存来源'}).click();
  await source('傍晚出发').waitFor();
  await source('map.png').locator('summary').click();
  await source('map.png').getByRole('button',{name:'展开预览 map.png'}).click();
  await page.getByRole('dialog',{name:'map.png 预览'}).waitFor();
  await button('关闭预览').click();
  await source('map.png').getByRole('button',{name:'移除来源 map.png'}).click();
  await source('map.png').waitFor({state:'hidden'});
  assert.equal((await read()).length,5);
  // Dropping a file inside an expanded card must not create another canvas node.
  await editor.evaluate(el=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File(['案内手册'], 'guide.txt', {type:'text/plain'}));
    el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  });
  await source('guide.txt').waitFor();
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes.length,key),1);
  await table.locator('summary').scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(output,'dataset-editing.png'),animations:'disabled'});
  // Dropping directly on the card imports the complete workbook and keeps the original file.
  const workbookParts={
    'xl/workbook.xml':'<workbook xmlns:r="r"><sheets><sheet name="航站楼" r:id="r1"/><sheet name="住宿" r:id="r2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>关西机场</t></is></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':'<worksheet><sheetData><row r="83"><c r="C83" t="inlineStr"><is><t>最后一家住宿</t></is></c></row></sheetData></worksheet>',
  };
  const bytes=Array.from(zipSync(Object.fromEntries(Object.entries(workbookParts).map(([k,v])=>[k,strToU8(v)]))));
  const card=button('画布数据集「数据集」');
  const surface=page.locator('[data-move-card]').filter({has:card});
  await surface.evaluate((target,bytes)=>{
    const transfer=new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)],'关西资料.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  },bytes);
  const workbook=source('关西资料.xlsx');
  await workbook.locator('summary').click();
  await field('预览工作表').selectOption('1');
  await workbook.getByRole('cell',{name:'最后一家住宿'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:path.join(output,'excel-sheet-preview.png'),animations:'disabled'});
  await button('关闭说明').click();
  assert.match(await surface.innerText(),/关西资料.xlsx/);
  assert.match(await surface.innerText(),/交通备注/,'a linked note need not have a node of its own');
  assert.equal(await surface.locator('.qw-node-sources li').count(),4);
  const stored=(await read()).at(-1);
  assert.equal(stored.file.size,bytes.length);
  assert.equal(stored.sheets[1].rows[0].cells[0].ref,'C83');

  const map='https://www.google.co.jp/maps/place/Kansai+Airport';
  await card.evaluate((target,url)=>{
    const data=new DataTransfer();data.setData('text/plain',url);
    target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },map);
  await surface.getByText('Google 地图 · Kansai Airport',{exact:true}).waitFor();
  assert.match(await surface.innerText(),/Kansai Airport/);
  await page.screenshot({path:path.join(output,'maps-source-card.png'),animations:'disabled'});
  assert.equal((await read()).at(-1).url,map);
  await page.reload();await openCanvas();
  await card.click();
  await source('Google 地图 · Kansai Airport').waitFor();
  assert.equal((await read()).find(s=>s.sheets).sheets[1].rows[0].cells[0].text,'最后一家住宿');
  assert.deepEqual(errors,[]);
  console.log('PASS: inline dataset creation, TSV/XLSX import, all sheets and sparse cells, direct Maps paste, notes, URL, text edits, attachments, image preview, removal and persistence.');
});

await withIsolatedPage({viewport:{width:1280,height:860}},async page=>{
  page.setDefaultTimeout(10000);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4944');
  const at='2031-03-01T08:00:00Z';
  const source={id:'reading',kind:'note',noteId:'article'};
  const original={id:source.noteId,title:'雨天备选',body:'不把原笔记正文复制到缩略图。',createdAt:at,updatedAt:at,
    attachments:[],revision:1,history:[],expansions:[]};
  const board={nodes:[{noteId:'data',displayTitle:'已选资料',x:40,y:50,dataset:{sources:[source]}}],links:[]};
  for(const [notes,title] of [
    [[original],'雨天备选'],[[{...original,title:'晴天路线',revision:2}],'晴天路线'],
    [[{...original,archivedAt:at}],'来源笔记已归档'],[[],'来源笔记已移除'],[[original],'雨天备选'],
  ]){
    await page.evaluate(({key,notes,board})=>localStorage.setItem(key,JSON.stringify({schema:1,notes,decisions:[],inspirationCanvas:board})),{key,notes,board});
    await page.reload();
    await openIdeaCanvas(page);
    const list=page.getByRole('list',{name:'最近加入的资料',exact:true});
    await list.getByText(title,{exact:true}).waitFor();
    assert.doesNotMatch(await list.innerText(),/原笔记正文/);
    await page.getByRole('button',{name:'编辑资料',exact:true}).click();
    await page.getByLabel('数据集来源',{exact:true}).getByText(title,{exact:true}).first().waitFor();
    assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).inspirationCanvas.nodes[0].dataset.sources,key),[source]);
  }
});
