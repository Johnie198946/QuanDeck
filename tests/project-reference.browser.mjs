import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT||'output/project-reference';
await mkdir(output,{recursive:true});
await withIsolatedPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1366,height:870}},async page=>{
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(12000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const click=(name,root)=>button(name,root).click();
  const shot=async name=>{await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});console.log(name)};
  const space=page.locator('main.qspace:visible');
  const chat=space.getByRole('region',{name:'项目对话消息'});
  const input=chat.getByRole('textbox',{name:'项目消息'});
  const evidence=space.getByRole('region',{name:'核对依据'});
  const enter=async()=>{
    await openWorkspace(page);
    await click('帮你管');await click('打开项目：放映设备');
    await space.waitFor();
  };
  const logo=async (selector,tool)=>{
    const img=selector.locator('.qd-reply-agent[data-provider="'+tool+'"] img');
    await img.first().waitFor();
    assert.ok(await img.first().evaluate(i=>i.complete&&i.naturalWidth>0));
  };
  try{
    await openWorkspace(page,origin);
    await page.evaluate(async()=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {addProjectCollectionRecord}=await import('/ui/workbench/projectSpaceCollectionData.ts');
      if(window.quandeckDesktop||(await api.listProjects()).length)throw Error('Requires clean, isolated test page');
      const {projectId}=await api.createProject({name:'放映设备'});
      const {project}=await api.getProjectSnapshot(projectId);
      await addProjectCollectionRecord(project,'展厅租赁单','主厅 4K 设备　¥328.50 / 天\n副厅 2K 设备　¥185.25 / 天\n技术人员另计');
      await addProjectCollectionRecord(project,'场务清单','主厅 4K，副厅 2K，共两台。');
      const {projectId:other}=await api.createProject({name:'剧院'});
      await addProjectCollectionRecord((await api.getProjectSnapshot(other)).project,'其他项目清单','无关内容');
      localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify([{id:'active',tool:'codex',projectPath:'',agentId:'a',connectionId:'example-a'}]));
    });
    await enter();
    await click('资料与成果',space.locator('.qspace-nav'));
    await click(/^问这份资料 展厅租赁单/,space);
    await logo(chat.locator('.qdt-start'),'codex');
    await click('加入比较',space);
    assert.equal(await button(/其他项目清单/,space.locator('.qdt-pick')).count(),0);
    await click('场务清单',space.locator('.qdt-pick'));
    await button('逐项比较',chat).waitFor();
    assert.equal(await space.locator('.qdt-passage').count(),2);
    await shot('01-compare');
    await page.evaluate(async()=>{
      const {KNOWLEDGE_STORAGE_KEY:key}=await import('/src/data/knowledgeNotes.ts');
      let update;
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);
          return true;
        },
        onProjectChatProgress:fn=>{update=fn;return ()=>{update=undefined}},
        answerProjectChat:async input=>{
          update({...input,stage:'accepted',provider:'claude'});
          return new Promise(resolve=>{window.finishReply=()=>resolve({...input,provider:'claude',sourceSessionId:'synthetic',sourceConnectionId:'example-b',
            answer:'两份清单的设备型号一致。主厅 4K 每天 ¥328.50，副厅 2K 每天 ¥185.25。报价未含技术人员费用。'})});
        }
      };
    });
    await input.fill('两种配置各多少钱，报价里包括哪些项目？');
    await click('发送消息',chat);
    await logo(chat.locator('.qpc-assistant'),'claude');
    await click('收起对话',space);
    await page.evaluate(()=>window.finishReply());
    await click('项目对话',space);
    await chat.locator('.qdt-number').first().waitFor();
    await logo(chat.locator('.qpc-assistant'),'claude');
    assert.equal(await chat.locator('.qdt-number').count(),2);
    await chat.locator('.qdt-number').filter({hasText:'328.50'}).click();
    await evidence.locator('mark').filter({hasText:'主厅 4K'}).waitFor();
    assert.doesNotMatch(await evidence.locator('mark').innerText(),/副厅/);
    await chat.locator('.qdt-number').filter({hasText:'185.25'}).click();
    await evidence.locator('mark').filter({hasText:'副厅 2K'}).waitFor();
    await shot('02-linked-value');
    await click('记为决策',evidence);
    const preview=space.getByRole('region',{name:'决策预览'});
    await preview.getByLabel('决定做什么').fill('租赁费按主厅和副厅分列');
    await click('确认记入概览',preview);
    await button(/^为什么这样定/,space).waitFor();
    await page.evaluate(async()=>{
      const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
      await mutateKnowledge(library=>{
        const record=library.notes.flatMap(n=>n.records||[]).find(r=>r.title==='展厅租赁单');
        record.body=record.body.replace('185.25','196.75');
      });
      localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify([{id:'now',tool:'hermes',connectionId:'other',projectPath:''}]));
    });
    await enter();
    const why=button(/^为什么这样定/,space);
    await why.getByText('1 处依据待复核').waitFor();
    await why.click();
    await logo(chat.locator('.qpc-assistant'),'claude');
    await evidence.getByRole('button',{name:/待复核/,pressed:true}).waitFor();
    await evidence.getByText('现在的原文').waitFor();
    assert.match(await evidence.innerText(),/185\.25/);
    assert.match(await evidence.innerText(),/196\.75/);
    assert.equal(await evidence.locator('mark.qdt-change').innerText(),'¥196.75');
    await shot('03-changed-price');
    await click('返回',evidence);
    const first=space.locator('.qdt-passage').first();
    await first.locator('mark').evaluate(el=>{
      const text=el.firstChild, start=text.nodeValue.indexOf('¥196.75');
      const range=document.createRange();
      range.setStart(text,start);range.setEnd(text,start+7);
      window.getSelection().removeAllRanges();window.getSelection().addRange(range);
    });
    await click('问选中文字',first);
    await chat.locator('.qdt-fragment').waitFor();
    assert.match(await chat.locator('.qdt-fragment').innerText(),/¥196\.75/);
    assert.doesNotMatch(await chat.locator('.qdt-fragment').innerText(),/主厅/);
    await click('移除选段',chat);
    await click('收起对话',space);
    assert.deepEqual(errors,[]);
    console.log('PASS scope isolation, selected comparison, provider handoff, background reply, two numeric links, one changed line, history, selection');
  }catch(e){
    console.error((await page.locator('body').innerText()).slice(-1250));
    await shot('failure');throw e;
  }
});
