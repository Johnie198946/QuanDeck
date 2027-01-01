
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-pages';
await mkdir(out,{recursive:true});
const key='quandeck.personal-knowledge.v1';
const title='春季工坊 · 开放日提案';
const body='## 第 1 页：来访者画像\n\n新访客与熟客的比例待确认。\n\n## 第 2 页：材料与体验\n\n旧木料做成一把椅子。\n\n## 第 3 页：讲师排班\n\n张老师负责上午场。';
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#eef3f9"/><path d="M190 530 L820 310 1390 440" stroke="#355689" stroke-width="8" fill="none"/><circle cx="820" cy="310" r="48" fill="#355689"/><text x="180" y="205" fill="#203355" font-family="sans-serif" font-size="68">一块木料的旅程</text></svg>';
for(const work of [true,false]){
  const name=work?'work':'note';
  await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    page.setDefaultTimeout(16000);
    page.setDefaultNavigationTimeout(90000);
    await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
    const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
    const tab=n=>page.getByRole('tab',{name:n,exact:typeof n==='string'});
    const saved=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
    const note=async()=> (await saved()).notes[0];
    const child=page.getByLabel('子页正文',{exact:true});
    const capture=async label=>page.screenshot({path:out+'/'+name+'-'+label+'.png'});
    const field=work?page.locator('#work-prompt'):page.getByLabel('继续梳理',{exact:true});
    async function open(){
      await button('帮你记').first().click();
      await button(title).click();
      await tab('对话').click();
    }
    try{
      await openWorkspace(page,url);
      await page.locator('.qds-start.compact').waitFor();
      await page.evaluate(({key,title,body,work})=>{
        const at=new Date().toISOString();
        const studio={kind:'note',manual:true,fromExisting:true,seed:title,...work&&{work:{refs:[]}},turns:[],clips:[],favorites:[]};
        const note={id:'spring-workshop',title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],studio};
        localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
      },{key,title,body,work});
      await page.reload();await open();
      await page.evaluate(({key,base,svg})=>{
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
            if(window.calls.length===1)await new Promise(resolve=>{window.finish=resolve});
            const answer=input.question.includes('SVG')?'\x60\x60\x60svg\n'+svg+'\n\x60\x60\x60':
              '## 一把椅子的诞生\n\n保留木料的纹理，让访客带走亲手制作的作品。\n\n讲师先演示榫卯，再分组操作。';
            return {requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
              stats:[{provider:'codex',requestId,model:'fixture'}],raw:answer,shape:{...base,answer}};
          },
        };
      },{key,base:readTravelReceipt({}),svg});
      const rail=page.getByRole('tablist',{name:'笔记分页'});
      assert.equal(await rail.count(),0);
      await button('新建子页').click();
      assert.equal(await button('按大纲建页').getAttribute('aria-pressed'),'true');
      await capture('outline');
      await button('创建 3 页').click();
      await child.waitFor();await rail.waitFor();
      assert.equal((await saved()).notes.length,1);
      assert.equal((await note()).body,body);
      await tab(/第 2 页 · 材料/).click();
      await page.waitForFunction(()=>document.querySelector('textarea[aria-label="子页正文"]')?.value.includes('旧木料'));
      await child.fill('木料回收，现场拆解。');
      await button('安排工作').click();
      const prepare=page.getByRole('dialog',{name:'安排工作'});
      assert.equal(await button('附上第 2 页文字',prepare).getAttribute('aria-pressed'),'false');
      assert.equal(await prepare.locator('#qprep-goal').inputValue(),'');
      await button('附上第 2 页文字',prepare).click();
      assert.equal(await button('预览任务',prepare).count(),0);
      await button(/^取材与要求/,prepare).click();
      await button('数据与参考',prepare).click();
      const chosen=prepare.locator('.qprep-stack');
      await chosen.getByText(/木料回收/).first().waitFor();
      assert.doesNotMatch(await chosen.innerText(),/熟客的比例|负责上午场/);
      await capture('prepare');
      await button('收起取材与要求',prepare).click();
      await button('已附第 2 页文字',prepare).click();
      await button('关闭',prepare).click();
      await prepare.waitFor({state:'hidden'});
      assert.equal((await note()).taskPreparation,undefined);
      await field.fill('帮我缩短这一页的文案');await field.press('Enter');
      await page.waitForFunction(()=>window.calls.length===1);
      const {input,admitted}=await page.evaluate(()=>window.calls[0]);
      assert.equal(input.noteId,'spring-workshop');
      assert.equal(admitted.id,input.requestId);assert.equal(admitted.page.number,2);
      assert.equal(admitted.question,'帮我缩短这一页的文案');assert.ok(!admitted.result);
      assert.match(input.context,/第 2 页/);assert.match(input.context,/木料回收/);
      assert.doesNotMatch(input.context,/老师负责|熟客|旧木料/);
      await tab(/第 3 页 · 讲师/).click();
      await child.fill('第三页手写的内容');
      await page.evaluate(()=>window.finish());
      await button('摘到第 2 页').waitFor();
      assert.equal(await button('摘到第 3 页').count(),0);
      assert.equal(await child.inputValue(),'第三页手写的内容');
      await capture('late');
      await button('摘到第 2 页').click();
      const dialog=page.getByRole('dialog',{name:'摘录回复'});
      await dialog.getByRole('checkbox',{name:/保留木料/}).check();
      await capture('pick');
      await button('追加到本页',dialog).click();
      await page.waitForFunction(()=>document.querySelector('textarea[aria-label="子页正文"]')?.value.includes('保留木料'));
      assert.doesNotMatch(await child.inputValue(),/榫卯/);
      await button('撤销写入').click();
      assert.equal(await child.inputValue(),'木料回收，现场拆解。');
      await button('SVG 素材库').click();
      await button('让 Agent 画本页').click();
      await page.waitForFunction(()=>document.querySelector('textarea[aria-label="向 Agent 提问"],textarea[aria-label="继续梳理"]')?.value.includes('SVG'));
      assert.equal(await page.evaluate(()=>window.calls.length),1);
      await field.press('Enter');
      await page.getByRole('img',{name:'单页 SVG 预览'}).waitFor();
      await button('SVG 素材库').click();
      const drawer=page.getByRole('dialog',{name:'SVG 素材库'});
      await button('粘贴源码',drawer).click();
      await drawer.getByLabel('SVG 源码').fill('<svg viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg"><image href="https://example.invalid/secret"/></svg>');
      await button('预览图形',drawer).click();
      await drawer.getByRole('alert').waitFor();
      assert.equal((await note()).pageBook.graphics,undefined);
      await button('粘贴源码',drawer).click();
      await button('复制源码',drawer).click();
      assert.equal(await page.evaluate(()=>window.copied),svg);
      const download=page.waitForEvent('download');
      await drawer.getByRole('link',{name:'下载 SVG'}).click();
      const file=await download;
      assert.match(file.suggestedFilename(),/\.svg$/);
      assert.equal(await readFile(await file.path(),'utf8'),svg);
      await capture('graphics');
      await button('放入第 2 页',drawer).click();
      await page.locator('.qnp-page .qnp-pictures img').waitFor();
      await capture('canvas');
      const persisted=await note();
      assert.equal(persisted.studio.turns.length,2);
      assert.equal(persisted.body,body);assert.equal(persisted.revision,1);
      assert.equal(persisted.pageBook.items[2].body,'第三页手写的内容');
      assert.equal(persisted.pageBook.items[1].graphics[0],persisted.pageBook.graphics[0].id);
      await button('SVG 素材库').click();
      const more=['访客','工序','工序'].map(name=>({name:name+'.svg',mimeType:'image/svg+xml',
        buffer:Buffer.from(svg.replace('一块木料的旅程',name))}));
      await drawer.locator('input[type=file]').setInputFiles(more);
      await button('全部收藏到本篇',drawer).click();
      await button('全部收藏到本篇',drawer).waitFor({state:'hidden'});
      assert.equal((await note()).pageBook.graphics.length,3);
      assert.equal((await note()).pageBook.items[1].graphics.length,1);
      await button('关闭素材库',drawer).click();
      await page.evaluate(key=>{
        const db=JSON.parse(localStorage.getItem(key));
        const turns=db.notes[0].studio.turns;
        const turn=structuredClone(turns[0]);delete turn.page;
        turn.id=turn.result.requestId='main-reply';
        turn.question='主笔记要补哪些内容？';
        turn.result.shape.answer=turn.result.raw='第一段保留讲师排班。\n\n第二段提醒准备安全手套。';
        turns.push(turn);localStorage.setItem(key,JSON.stringify(db));
      },key);
      await page.reload();await open();
      assert.equal((await note()).pageBook.graphics.length,3);
      await button('摘到正文').click();
      await dialog.getByRole('checkbox',{name:/准备安全手套/}).check();
      await button('追加到主笔记',dialog).click();
      await dialog.waitFor({state:'hidden'});
      const revised=await note();
      assert.ok(revised.body.includes('第二段提醒准备安全手套。'));
      assert.ok(!revised.body.includes('第一段保留讲师排班。'));
      assert.deepEqual(revised.pageBook.items,persisted.pageBook.items);
      await capture('main');
      await tab(/第 2 页 · 材料/).click();
      await page.locator('.qnp-page .qnp-pictures img').waitFor();
      assert.equal(await child.inputValue(),'木料回收，现场拆解。');
      await tab(/第 2 页 · 材料/).press('ArrowRight');
      await page.waitForFunction(()=>document.querySelector('textarea[aria-label="子页正文"]')?.value.includes('第三页手写'));
      await button('管理页面').click();
      const row=page.getByRole('dialog',{name:'管理页面'}).getByRole('button',{name:/讲师排班/});
      await row.press('Alt+ArrowUp');
      await tab(/第 2 页 · 讲师/).waitFor({state:'attached'});
      await button('关闭管理页面',page.getByRole('dialog')).click();
      await page.setViewportSize({width:390,height:844});
      await capture('mobile');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      const manager=page.getByRole('dialog',{name:'管理页面'});
      await button('管理页面').click();
      const enabled=manager.locator('[data-page][aria-disabled="false"]');
      const active=manager.locator('[data-page]:focus');
      for(const title of ['来访者画像','材料与体验','讲师排班']){
        const item=manager.locator('[data-page]').filter({hasText:title});
        await enabled.filter({hasText:title}).waitFor();
        await item.press('Delete');
        await item.waitFor({state:'detached'});
        if(title==='讲师排班')continue;
        const remaining=enabled.filter({hasText:'讲师排班'});
        await remaining.waitFor();
        assert.equal(await active.getAttribute('title'),'讲师排班','focus a surviving page, never Restore');
        if(title==='来访者画像'){
          const next=enabled.filter({hasText:'材料与体验'});
          await next.focus();
          await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
          assert.equal(await active.getAttribute('title'),'材料与体验','a late callback cannot redirect Delete');
        }
      }
      await manager.waitFor({state:'hidden'});
      await rail.waitFor({state:'detached'});
      assert.equal((await note()).pageBook.items.filter(p=>p.hidden).length,3);
      await button('管理页面').click();
      await button('恢复 材料与体验',manager).click();
      await button('返回主笔记').waitFor();
      assert.equal(await rail.count(),0,'one child uses a direct shortcut, no tab bar');
      await page.locator('.qnp-page .qnp-pictures img').waitFor();
      await capture('single-page');
      await button('返回主笔记').click();
      const single=button('打开子页 材料与体验');
      await single.waitFor();
      await capture('single-main');
      assert.equal(await rail.count(),0);
      await single.click();
      await button('返回主笔记').waitFor();
      assert.equal(await child.inputValue(),'木料回收，现场拆解。');
      assert.deepEqual(errors,[]);
      console.log('PASS pages',name);
    }catch(error){
      await capture('failure');
      console.log((await page.locator('body').innerText()).slice(-540));
      throw error;
    }
  });
}
