import assert from 'node:assert/strict';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const storage='quandeck.personal-knowledge.v1';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1500,height:1050}},async page=>{
  page.setDefaultTimeout(10000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(key=>{
    const at=new Date().toISOString(), fence=String.fromCharCode(96).repeat(3);
    const idea=(id,text)=>fence+'quandeck\n'+JSON.stringify({kind:'idea',id,steps:[],fields:{text}})+'\n'+fence;
    const left=idea('origin','找北陆冬天的旅馆。');
    const body=left+'\n\n'+idea('target','核实冬季的船班。');
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[{
      id:'idea-ui-test',title:'想法交互验收',body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],
      expansions:[{id:'prior',at,sourceIdeaId:'origin',selection:{quote:left,offset:0,before:'',after:body.slice(left.length)},question:'哪家旅馆？',answer:'候选温泉旅馆，冬天走小牧港。',sourceIds:[]}],
    }]}));
  },storage);
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'想法交互验收',exact:true}).click();

  const first=page.locator('.qd-note-edit [data-idea-card="origin"]');
  const second=page.locator('.qd-note-edit [data-idea-card="target"]');
  const sidebar=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
  await first.getByRole('button',{name:'想法',exact:true}).click();
  await sidebar.getByText('候选温泉旅馆，冬天走小牧港。',{exact:true}).waitFor();
  assert.equal(await sidebar.getByRole('button',{name:/^(插入到正文|展开为段落|设为结论)$/}).count(),0);
  const noCardControls=first.getByRole('button',{name:/添加结论|查看批注/});
  assert.equal(await noCardControls.count(),0);

  const selectText=async (where,text)=>where.evaluate((root,selected)=>{
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const node=walker.currentNode, start=node.textContent.indexOf(selected);
      if(start<0)continue;
      const range=document.createRange();range.setStart(node,start);range.setEnd(node,start+selected.length);
      window.getSelection().removeAllRanges();window.getSelection().addRange(range);
      return;
    }
    throw Error('Text was not found: '+selected);
  },text);
  await first.locator('textarea').evaluate(field=>{field.focus();field.setSelectionRange(1,3);field.dispatchEvent(new Event('select',{bubbles:true}));});
  await page.getByRole('button',{name:'就这段提问',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await first.locator('textarea').blur();
  const prior=sidebar.locator('[data-work-turn="answer:prior"]');
  await selectText(prior.locator('[data-experience-answer="prior"]'),'小牧港');
  const toolbar=page.getByRole('group',{name:'选段操作',exact:true});
  await toolbar.getByRole('button',{name:'就这段提问',exact:true}).waitFor();
  await toolbar.getByRole('button',{name:'发送选段到项目'}).waitFor();
  await toolbar.getByRole('button',{name:'收藏选段到项目'}).waitFor();
  await toolbar.getByRole('button',{name:'记为经验'}).waitFor();
  await page.evaluate(key=>{
    window.ideaQuestions=[];
    window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{if(localStorage.getItem(key)!==before)return false;localStorage.setItem(key,after);return true;},
      expandKnowledge:async request=>{window.ideaQuestions.push(request);return {answer:'可以继续核实。',sourceIds:[]};}};
  },storage);
  await toolbar.getByRole('button',{name:'就这段提问',exact:true}).click();
  const composer=page.getByRole('dialog',{name:'就这段提问'});
  await composer.getByRole('textbox',{name:'补充问题'}).fill('  从这个港口怎样走？  ');
  await composer.getByRole('button',{name:'发送问题'}).click();
  await page.waitForFunction(()=>window.ideaQuestions.length===1);
  assert.deepEqual(await page.evaluate(()=>{
    const sent=window.ideaQuestions[0];
    return [sent.question,sent.selection.quote,sent.parentAnswerId,sent.notePurpose];
  }),['  从这个港口怎样走？  ','小牧港','prior','idea']);

  const collection=sidebar.locator('.qn-work-row[data-comment-kind="idea"][data-work-current]');
  const result=collection.locator('.qn-work-text');
  await result.getByText('可以继续核实。',{exact:true}).waitFor();
  const versions=collection.getByLabel('选择历史回复');
  assert.equal(await versions.locator('option').count(),2);
  await versions.selectOption('answer:prior');
  await result.getByText('候选温泉旅馆，冬天走小牧港。',{exact:true}).waitFor();
  await collection.getByRole('button',{name:'回到最新'}).click();
  await result.getByText('可以继续核实。',{exact:true}).waitFor();
  await collection.locator('.qn-work-open').click();
  await result.waitFor({state:'hidden'});

  const source=await first.locator('[data-idea-port="right"]').boundingBox();
  const target=await second.locator('[data-idea-port="top"]').boundingBox();
  assert.ok(source && target);
  await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
  await page.mouse.down();
  await page.mouse.move(target.x+target.width/2,target.y-6,{steps:10});
  await page.locator('.qn-idea-drag-line[data-snapped="true"]').waitFor();
  await page.mouse.up();
  await page.locator('.qn-idea-wires path').first().waitFor();
  assert.equal(await page.getByRole('dialog',{name:'连接思路'}).count(),0);
  await first.getByRole('button',{name:'想法',exact:true}).click();
  const connection = sidebar.getByText('连接到 · 核实冬季的船班。',{exact:true});
  if (!await connection.isVisible()) await sidebar.getByText('思路与结论',{exact:false}).first().click();
  await sidebar.getByText('连接到 · 核实冬季的船班。',{exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'想法交互验收',exact:true}).click();
  await page.locator('.qn-idea-wires path').first().waitFor();
  console.log('PASS: editable card selection, answer toolbar and exact follow-up excerpt, comment sidebar and magnetic drag persisted.');
});
