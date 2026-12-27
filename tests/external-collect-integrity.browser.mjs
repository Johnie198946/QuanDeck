import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {collectionPage} from './fixtures/external-collection.mjs';

async function screenshot(page,name) {
  const out=process.env.QUANDECK_UI_OUTPUT;
  if(out){
    await mkdir(out,{recursive:true});
    await page.screenshot({path:join(out,name+'.png'),animations:'disabled',scale:'css'});
  }
}

async function queueAndRetry(newPage){
  const {page,button,capture,picker,notes,close}=await collectionPage(newPage);
  const initial=await notes();
  const long='先核对整段，再选择目标。\n'+'测'.repeat(5900)+'末行';
  await page.setViewportSize({width:390,height:560});
  await page.evaluate(long=>{
    window.collect({text:long});
    for(let i=2;i<=9;i++)window.collect({text:'排队的第 '+i+' 条'});
  },long);
  await picker.getByRole('alert').filter({hasText:'未加入'}).waitFor();
  await picker.getByText('还有 7 条待确认').waitFor();
  const preview=picker.locator('.qd-note-picker-preview');
  assert.equal(await preview.textContent(),long);
  assert.ok(await preview.evaluate(el=>{
    el.scrollTop=el.scrollHeight;
    return el.scrollTop>0&&el.scrollWidth<=el.clientWidth+1;
  }));
  for(const el of [picker,button('新建笔记',picker),button('行前调研',picker)]){
    assert.ok(await el.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&el.clientWidth>=el.scrollWidth-1;
    }));
  }
  await screenshot(page,'narrow-queue');
  for(let i=1;i<=8;i++){
    if(i>1)await picker.getByText('排队的第 '+i+' 条',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
  }
  await close();
  assert.deepEqual(await notes(),initial);
  await page.setViewportSize({width:1030,height:740});

  // Simulate a disk failure after saving the attachment but before publishing
  // the knowledge revision. Retrying uses a new file and retains only that one.
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=8;canvas.height=3;
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const bytes=await blob.arrayBuffer(),host=window.quandeckDesktop;
    const save=host.compareKnowledge;
    window.stored=[];window.removed=[];
    host.saveAttachment=async(_project,file)=>{
      const id='test-file-'+(window.stored.length+1);
      window.stored.push(id);
      return {id,name:file.name,type:file.type,size:bytes.byteLength};
    };
    host.removeAttachment=async(_project,id)=>{window.removed.push(id)};
    host.compareKnowledge=async(...args)=>{
      if(window.stored.length===1)throw Error('模拟写入失败');
      return save(...args);
    };
    host.readAttachment=async()=>bytes;
    window.collect({image:bytes});
  });
  await button('行前调研',picker).click();
  await picker.getByRole('alert').filter({hasText:'模拟写入失败'}).waitFor();
  await picker.getByRole('img',{name:'待收藏的图片'}).waitFor();
  assert.deepEqual(await notes(),initial);
  assert.deepEqual(await page.evaluate(()=>window.removed),['test-file-1']);
  await button('行前调研',picker).click();
  await close();
  const [saved]=await notes();
  assert.deepEqual(saved.attachments.map(f=>f.id),['test-file-2']);
  assert.ok(saved.body.includes('attachment:test-file-2')&&!saved.body.includes('test-file-1'));

  // One accepted decision, one pending decision and a double click.
  await page.evaluate(()=>{
    const host=window.quandeckDesktop,save=host.compareKnowledge;
    host.compareKnowledge=async(...args)=>{
      await new Promise(resolve=>{window.finishSave=resolve});
      host.compareKnowledge=save;
      return save(...args);
    };
  });
  await capture('只能写入一次');
  await button('行前调研',picker).evaluate(el=>{el.click();el.click()});
  await page.waitForFunction(()=>!!window.finishSave);
  await capture('保存期间到达的下一条');
  assert.ok(await button('取消',picker).isDisabled());
  await page.keyboard.press('Escape');
  await picker.getByText('只能写入一次',{exact:true}).waitFor();
  await page.evaluate(()=>window.finishSave());
  await picker.getByText('保存期间到达的下一条',{exact:true}).waitFor();
  await button('取消',picker).click();
  await close();
  const [{body}]=await notes();
  assert.equal(body.split('只能写入一次').length,2);
  assert.ok(!body.includes('保存期间到达的下一条'));
  assert.deepEqual(await page.evaluate(()=>[window.previews,window.turns]),[[],[]]);
  console.log('PASS narrow 6,000-character preview, overflow, Escape, attachment cleanup/retry, in-flight capture and duplicate click');
}

async function tripAndTables(newPage){
  const {page,button,capture,picker,notes,close}=await collectionPage(newPage);
  const info=await page.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {newTripDay}=await import('/src/data/tripPlan.ts');
    const note={...blankNote('old-trip'),title:'旧行程',body:'保留这份旅行攻略。',
      projectTripPlan:{title:'海湾',revision:5,ideas:[],days:[newTripDay('出发')]}};
    await mutateKnowledge(lib=>{lib.notes.unshift(note)});
    return note;
  });
  const raw='【北门怎么走 - 测试作者】 https://xhslink.com/a/fixture';
  await capture(raw);
  await picker.getByText('旅行 · 素材收集站').waitFor();
  await button(info.title,picker).click();
  await close();
  await page.getByRole('heading',{name:'素材收集站'}).waitFor();
  await screenshot(page,'travel-original');
  const trip=async()=>(await notes()).find(n=>n.id===info.id);
  const t=await trip();
  assert.equal(t.studio.collected[0].url,'https://xhslink.com/a/fixture');
  assert.equal(t.studio.collected[0].body,raw);
  assert.deepEqual(t.projectTripPlan,info.projectTripPlan);
  assert.equal(t.body,info.body);
  await capture(raw);
  await button(info.title,picker).click();
  await picker.getByRole('alert').filter({hasText:'已在素材收集站'}).waitFor();
  await button('取消',picker).click();
  assert.equal((await trip()).studio.collected.length,1);
  await capture('现场记录\n\n场地\t名额\t备注\n"甲|乙"\t8\t\n南门\t12\t"上午\n下午"');
  await button('新建笔记',picker).click();
  await close();
  const tables=page.locator('.qdw-root table:visible');
  const table=tables.first();
  await table.waitFor();
  const grid=(scope=table)=>scope.locator('tr').evaluateAll(rows=>rows.map(row=>[...row.cells].map(cell=>cell.textContent.trim())));
  const expected=[['场地','名额','备注'],['甲|乙','8',''],['南门','12','上午\u2028下午']];
  assert.deepEqual(await grid(),expected);
  await capture('| 时段 |  | 余量 |\n| :--- | --- | ---: |\n| 上午 | 东\\|西 | 3 |\n| 下午 | 南 |  |');
  await button('现场记录',picker).click();
  await close();
  await tables.nth(1).waitFor();
  const times=[['时段','','余量'],['上午','东|西','3'],['下午','南','']];
  assert.deepEqual(await grid(tables.nth(1)),times);
  await screenshot(page,'imported-table');
  await page.reload();
  await button('帮你记').click();
  if(!await table.isVisible())await button('现场记录').first().click();
  await table.waitFor();
  assert.deepEqual(await grid(),expected);
  assert.deepEqual(await grid(tables.nth(1)),times);
  assert.deepEqual(await page.evaluate(()=>[window.previews,window.turns]),[[],[]]);
  console.log('PASS legacy travel, social original, duplicate, preserved plan, mixed text/TSV, Markdown tables, quoted cells and reload');
}

async function liveAnswer(newPage){
  const {page,key,button,picker,notes,capture,close}=await collectionPage(newPage);
  await button('首页').click();
  await button('添加日程').waitFor();
  const note=(await notes())[0];
  await page.evaluate(async note=>{
    const {noteDraftSession}=await import('/src/components/knowledge/noteDraft.ts');
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {askNoteQuestion}=await import('/src/components/knowledge/noteQuestion.ts');
    window.quandeckDesktop.expandKnowledge=turn=>new Promise(resolve=>{
      window.turns.push(turn);
      window.answerNow=()=>resolve({answer:'地铁和机场大巴可分别核价。',sourceIds:[note.id]});
    });
    const range=makeSelection(note.body,0,note.body.length);
    askNoteQuestion(noteDraftSession(note,true),range,range.quote,'如何比较交通费？');
  },note);
  await page.waitForFunction(()=>!!window.answerNow);
  const added='原问题发出后才收到的资料。';
  await capture(added);
  await button(note.title,picker).click();
  await close();
  assert.ok(await button('添加日程').isVisible(),await page.locator('.qd-product-shell').getAttribute('class'));
  const turns=await page.evaluate(()=>window.turns);
  assert.equal(turns.length,1);
  assert.ok(!JSON.stringify(turns).includes(added));
  await page.evaluate(()=>window.answerNow());
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].expansions.length===1,key);
  const after=(await notes())[0];
  assert.ok(after.body.endsWith(added));
  assert.equal(after.expansions[0].selection.quote,note.body);
  assert.equal(after.expansions[0].answer,'地铁和机场大巴可分别核价。');
  assert.equal(await page.evaluate(()=>window.turns.length),1);
  console.log('PASS collection during a pending answer preserves the view, original anchor and single explicit request');
}

await withBrowser(async newPage=>{
  await queueAndRetry(newPage);
  await tripAndTables(newPage);
  await liveAnswer(newPage);
});
