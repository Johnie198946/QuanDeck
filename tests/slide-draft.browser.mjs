import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/slide-draft';
await mkdir(out,{recursive:true});
const key='quandeck.personal-knowledge.v1',title='社区工坊开放日',body='先排好课程，再确定每场志愿者人数。';
const question='帮我列出开放日 PPT 的纲要和描述';
const deck=[
  '## P01 开放日的三步体验\n结论：亲手做一张木凳。\n- 选材：现场选择木料\n- 打磨：顺着木纹轻磨\n- 装配：在指导下拼合\n画面：三步流程\n素材：课堂记录第 19 页',
  '## P02 两种参与方式\n结论：动手与观摩分开报名。\n- 动手组：分组完成作品\n- 观摩组：跟随讲师参观\n画面：左右对比\n素材：报名表',
  '## P03 志愿者培训\n结论：不同岗位分别培训。\n- 讲师：演示工具\n- 助教：指导操作\n- 引导员：分发材料\n画面：分层架构\n素材：志愿服务手册',
].join('\n\n');
const legacy=[
  '第一章 抵达（P1–3） · P1 集合：门口签到。 · P2 引导：找到各组座位。 · P3 预约：选择时段。',
  '第二章 选材（P4-P5） ・ P4 木料：选样。 ・ P5 工具：领取。',
  '第三章 课程（P6-10）',
  ...['打磨','描线','切割','上色','合影'].map((name,i)=>'- P'+(i+6)+' '+name+'：由讲师现场示范。'),
  '第四章 散场（P11–12）','- P11 照片：现场打印。','- P12 物料：核对数量。','- 素材：旧版 P6、P14、P16、P19。',
  '第五章 收尾（P13–14）','- P13 复盘：收集反馈。','- P14 总结：登记下一轮建议。','- 素材：反馈表。',
  '三、配套材料','后勤联络清单',
].join('\n');

for(const mode of ['note','work','legacy','task']){
  await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
    const shot=label=>page.screenshot({path:out+'/'+mode+'-'+label+'.png',animations:'disabled'});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(90000);
    await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    const button=(name,scope=page)=>scope.getByRole('button',{name,exact:typeof name==='string'});
    const tab=name=>page.getByRole('tab',{name,exact:typeof name==='string'});
    const saved=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const rail=page.getByRole('tablist',{name:'笔记分页'});
    const writer=page.getByLabel('子页正文',{exact:true});
    const head=page.getByLabel('子页标题',{exact:true});
    const open=async()=>{
      await button('帮你记').first().click();
      if(!await button('安排工作').isVisible())await button(title).first().click();
      if(mode!=='task')await tab('对话').click();
    };
    try{
      await page.addInitScript(({key,title,body,mode})=>{
        if(localStorage.getItem(key))return;
        const at=new Date().toISOString();
        const studio={kind:'note',manual:true,fromExisting:true,seed:title,turns:[],clips:[],favorites:[],
          ...mode==='work'&&{work:{refs:[]}}};
        const note={id:'open-day',title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],studio};
        localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
      },{key,title,body,mode});
      if(mode==='task')await installNoteBridge(page,{projectName:'开放日',relayTasks:true,parallel:true,agentCount:3});
      await openWorkspace(page,url);
      if(mode==='legacy'){
        await page.evaluate(async({key,legacy,question,base})=>{
          const {legacyOutlinePages}=await import('/src/data/notePages.ts');
          const db=JSON.parse(localStorage.getItem(key)),note=db.notes[0],at=note.createdAt;
          note.studio.turns.push({id:'old',at,mode:'note',question,memoryScope:'',result:{requestId:'old',noteId:note.id,mode:'note',revision:1,
            at,stats:[],sourceIds:[],raw:legacy,shape:{...base,answer:legacy}}});
          note.pageBook={version:1,items:legacyOutlinePages(legacy).map((p,i)=>({...p,id:'old'+(i+6),version:1,updatedAt:at,from:{turnId:'old'}}))};
          if(note.pageBook.items.length!==9)throw Error('Unexpected legacy input');
          localStorage.setItem(key,JSON.stringify(db));
        },{key,legacy,question,base:readTravelReceipt({})});
        await page.reload();
      }
      await open();
      if(mode==='task'){
        await button('安排工作').click();
        const dialog=page.getByRole('dialog',{name:'安排工作'});
        await dialog.getByLabel('希望交付什么？').fill(question);
        await dialog.getByLabel('执行方式').selectOption('antigravity');
        await button('发送任务',dialog).click();
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        const sent=await page.evaluate(()=>window.noteDispatchCalls[0].prompt);
        assert.match(sent,/## P01 短标题/);
        await page.evaluate(async answer=>window.completePart(0,answer),deck);
        await rail.waitFor();
        const note=await saved();
        assert.equal(note.pageBook.items.length,3);
        assert.ok(note.pageBook.items[0].from.receiptId);
        assert.equal(note.body,body);
        assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1);
        await tab(/第 2 页 · 两种/).click();
        await button('原结果').waitFor();
        await shot('public-receipt');
        await tab('主笔记').click();
        await button('安排工作').click();
        await dialog.getByLabel('希望交付什么？').fill('把开放日 PPT 调整成两页，请更新逐页大纲。');
        await dialog.getByLabel('执行方式').selectOption('antigravity');
        await button('发送任务',dialog).click();
        await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
        const revised=deck.split('## P03')[0].trim().replace('亲手做一张木凳','本周体验木作');
        await page.evaluate(answer=>window.completePart(1,answer),revised);
        await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].pageBook?.items.length===2,key);
        const next=await saved();
        assert.equal(next.pageBook.items[0].id,note.pageBook.items[0].id);
        assert.match(next.pageBook.items[0].body,/本周体验木作/);
        assert.equal(next.pageBook.previousOutline.items.length,3);
        assert.notEqual(next.pageBook.items[0].from.receiptId,note.pageBook.items[0].from.receiptId);
        assert.equal(next.body,body);
        await page.reload();await open();
        await rail.waitFor();
        assert.equal((await saved()).pageBook.items.length,2);
      }else if(mode==='legacy'){
        await tab(/第 14 页 · 总结/).waitFor({state:'attached'});
        assert.equal((await saved()).pageBook.items[5].id,'old6');
        await tab(/第 12 页 · 物料/).click();
        assert.match(await writer.inputValue(),/核对数量.*\s+素材：旧版 P6、P14、P16、P19。/);
        await shot('corrected');
        await tab(/第 14 页 · 总结/).click();
        assert.doesNotMatch(await writer.inputValue(),/后勤|配套材料/);
      }else{
        await page.evaluate(({key,base,deck})=>{
          window.calls=[];
          Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>{window.copied=v}}});
          window.quandeckDesktop={
            readKnowledge:async()=>localStorage.getItem(key),
            compareKnowledge:async(before,json)=>{
              if(localStorage.getItem(key)!==before)return false;
              localStorage.setItem(key,json);return true;
            },
            onNoteAnswerProgress:()=>()=>{},prepareAssistant:async()=>{},
            composeStudio:async input=>{
              const {requestId,noteId,revision,mode}=input;
              const admitted=JSON.parse(localStorage.getItem(key)).notes[0].studio.turns.at(-1);
              window.calls.push({input,admitted});
              const answer=admitted.page?
                '## P01 改成两步体验\n结论：体验拼装过程。\n- 打磨\n- 拼合\n画面：两步流程\n素材：课程记录':deck;
              return {requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
                stats:[{provider:'codex',requestId,model:'fixture'}],raw:answer,shape:{...base,answer}};
            },
          };
        },{key,base:readTravelReceipt({}),deck});
        const field=mode==='work'?page.locator('#work-prompt'):page.getByLabel('继续梳理',{exact:true});
        await field.fill(question);await field.press('Enter');
        await rail.waitFor();
        assert.equal(await page.getByRole('dialog').count(),0);
        assert.equal((await saved()).body,body);
        assert.equal((await saved()).pageBook.items.length,3);
        assert.equal(await page.evaluate(()=>window.calls[0].admitted.methodPlan.stage),'presentation-outline');
        const toc=page.getByRole('group',{name:'大纲页码'});
        await button(/开放日的三步体验/,toc).click();
        await writer.waitFor();
        assert.equal(await head.inputValue(),'开放日的三步体验');
        assert.match(await writer.inputValue(),/结论：亲手做一张木凳。/);
        assert.equal(await button('摘到第 1 页').count(),0);
        await shot('page');
        await button('原对话').click();
        const original=page.locator('details.qnp-original');
        await original.locator('[data-message]').waitFor();
        await button('摘到第 1 页',original).waitFor();
        await original.locator('summary').click();
        await toc.waitFor();
        await button('新建子页').click();
        await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='子页标题');
        assert.equal(await head.inputValue(),'新页面');
        await page.keyboard.type('Bonus');
        await head.press('Enter');
        await writer.fill('新加的一页保留这里的讲师批注。');
        await button(/Bonus/,toc).waitFor();
        assert.equal(await toc.getByRole('button').count(),4);
        await button('删除第 2 页').click();
        await button('撤销删除').click();
        assert.equal(await head.inputValue(),'Bonus');
        assert.match(await writer.inputValue(),/讲师批注/);
        await tab(/第 2 页 · Bonus/).focus();
        await page.keyboard.press('Delete');
        await tab(/第 2 页 · 两种/).waitFor({state:'attached'});
        assert.equal(await toc.getByRole('button').count(),3);
        for(const [n,type] of [[2,'对比'],[3,'分层'],[1,'流程']]){
          await tab(new RegExp('第 '+n+' 页 ·')).click();
          await button('SVG 素材库').click();
          const drawer=page.getByRole('dialog',{name:'SVG 素材库'});
          await drawer.getByText('随文预览 · '+type+'图',{exact:true}).waitFor();
          const img=drawer.locator('figure img');
          await img.evaluate(el=>el.decode());
          await shot(type);
          assert.equal((await saved()).pageBook.graphics,undefined);
          await button('复制源码',drawer).click();
          const svg=await page.evaluate(()=>window.copied);
          assert.match(svg,/<g id="part-1">/);
          if(n===1){
            assert.match(svg,/打磨/);
            assert.doesNotMatch(svg,/讲师批注|第 19 页|<image/);
            await button('放入第 1 页',drawer).click();
            await page.locator('.qnp-page .qnp-pictures img').waitFor();
          }else await button('关闭素材库').click();
        }
        assert.equal((await saved()).pageBook.graphics.length,1);
        assert.equal(await page.evaluate(()=>window.calls.length),1);
        await field.fill('调整这一页，突出两个步骤');await field.press('Enter');
        await button('采用第 1 页').click();
        await page.waitForFunction(()=>document.querySelector('[aria-label="子页标题"]')?.value==='改成两步体验');
        assert.equal((await saved()).pageBook.items[0].graphics.length,1);
        assert.equal((await saved()).pageBook.items.filter(p=>!p.hidden).length,3);
        await button('SVG 素材库').click();
        const changed=page.getByRole('dialog',{name:'SVG 素材库'});
        await changed.getByText('随文预览 · 流程图',{exact:true}).waitFor();
        await button('复制源码',changed).click();
        assert.doesNotMatch(await page.evaluate(()=>window.copied),/选材/);
        await button('更新本页配图',changed).waitFor();
        await page.waitForFunction(()=>!/已复制 SVG 源码|已放入第 1 页|已写入|已采用|已复制到/.test(document.body.innerText));
        await shot('reuse');
        await button('关闭素材库').click();
        await button('撤销写入').click();
        assert.equal(await head.inputValue(),'开放日的三步体验');
        assert.match(await writer.inputValue(),/选材/);
        await writer.press('Control+s');
        await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].pageBook.items[0].body.includes('选材'),key);
        await page.setViewportSize({width:390,height:844});
        await shot('compact');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
        await page.setViewportSize({width:1440,height:920});
      }
      if(mode!=='task'){
        await page.reload();await open();
        await rail.waitFor();
        const book=(await saved()).pageBook;
        assert.equal(book.items.filter(p=>!p.hidden).length,mode==='legacy'?14:3);
        if(mode!=='legacy'){
          assert.equal(book.graphics.length,1);
          assert.equal(book.items[1].hidden,true);
          await button('管理页面').click();
          await button('恢复 Bonus').click();
          await writer.waitFor();
          assert.match(await writer.inputValue(),/讲师批注/);
          if(mode==='work'){
            const oldId=book.items[0].diagram;
            assert.equal(oldId,book.graphics[0].id);
            // Another page deliberately reuses this drawing as ordinary artwork.
            await button('SVG 素材库').click();
            const drawer=page.getByRole('dialog',{name:'SVG 素材库'});
            await button('放入第 2 页',drawer).click();
            await drawer.waitFor({state:'hidden'});
            await tab(/第 1 页 · 开放日/).click();
            await writer.fill('画面：复核 → 交付');
            await writer.press('Control+s');
            await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].pageBook.items[0].body.includes('复核'),key);
            await button('SVG 素材库').click();
            await button('更新本页配图',drawer).click();
            await drawer.waitFor({state:'hidden'});
            await page.reload();await open();await rail.waitFor();
            const updated=(await saved()).pageBook;
            assert.equal(updated.graphics.length,2);
            assert.ok(updated.items[0].diagram&&updated.items[0].diagram!==oldId);
            assert.deepEqual(updated.items[0].graphics,[updated.items[0].diagram]);
            assert.deepEqual(updated.items[1].graphics,[oldId]);
            assert.equal(updated.items[1].diagram,undefined);
            assert.match(updated.graphics[1].source,/复核/);
            assert.match(updated.graphics[0].source,/选材/);
          }
        }
      }
      assert.deepEqual(errors,[]);
      console.log('PASS outline',mode);
    }catch(e){
      await shot('failure').catch(()=>{});
      const result=await saved().catch(()=>null);
      console.error(mode,{pages:result?.pageBook?.items.length,plan:result?.studio?.turns.at(-1)?.methodPlan,issue:result?.studio?.turns.at(-1)?.error});
      if(mode==='task')console.error(await page.evaluate(async()=>Object.values((await window.noteDispatchStore.load()).tasks).map(t=>[t.noteGoal,t.inputs?.[0]?.noteSource])));
      throw e;
    }
  });
}
