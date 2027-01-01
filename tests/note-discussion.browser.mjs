// Run against the dev server. Never contact an Agent or the user's local storage.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-discussion';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedContexts(async newContext=>{
  const context=await newContext({viewport:{width:1440,height:900},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const shot=async name=>{await mkdir(out,{recursive:true});await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'})};
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const tabs=page.getByRole('tablist',{name:'笔记侧栏'});
  const list=tabs.getByRole('tab',{name:'批注与任务'}),chat=tabs.getByRole('tab',{name:'对话'});
  const work=page.getByRole('tabpanel',{name:'批注与任务'});
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const field=page.getByRole('textbox',{name:/继续梳理|向 Agent 提问/});
  const input=work.getByRole('textbox',{name:'批注内容'});
  const key='quandeck.personal-knowledge.v1';
  const title='开放日 · 接待安排',line='给首次到访的家庭安排体验活动。';
  const body='## 参观路线\n\n'+line+'\n\n下周二确认材料预算，每场预留十五分钟更换器材。';
  const annotation='建议增设一条亲子路线。',question='怎样让第一次来的家庭更容易参与？';
  const answer='入口设置两条路线。首次到访的家庭先看演示，再进入亲子工坊，每组安排一位志愿者。';
  const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0],key);
  const requests=()=>page.evaluate(()=>window.asked);
  const expectFocus=el=>el.and(page.locator(':focus')).waitFor();
  const select=async(text,root=editor)=>root.evaluate((el,text)=>{
    el.focus({preventScroll:true});
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const node=walker.currentNode,i=node.nodeValue.indexOf(text);
      if(i<0)continue;
      const r=new Range();r.setStart(node,i);r.setEnd(node,i+text.length);
      const s=getSelection();s.removeAllRanges();s.addRange(r);
      el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
      return;
    }
    throw Error('Missing selection');
  },text);
  async function open(kind,withTools=false){
    if(kind)await page.evaluate(({key,title,body,kind,withTools})=>{
      const at=new Date().toISOString();
      const note={id:'activity',title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[]};
      if(withTools){
        note.body+='\n\n## 材料预算\n\n下周确认。';
        note.attachments.push({id:'checklist',name:'接待清单.txt',size:12,type:'text/plain'});
      }
      if(kind==='direct')note.studio={kind:'note',seed:body,manual:true,fromExisting:true,clips:[],turns:[],favorites:[],work:{refs:[]}};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },{key,title,body,kind,withTools});
    await page.reload();
    await button('帮你记').click();
    await button(title).click();
    await list.click();
    await work.waitFor();
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(),['批注与任务','对话']);
    assert.equal(await list.getAttribute('aria-selected'),'true');
    assert.equal(await page.locator('.qr-context-switch,.qr-context-map,.qn-work-tools').count(),0);
    assert.doesNotMatch(await page.locator('aside[aria-label="批注与对话"]').innerText(),/叙事地图|底图|记灵感|理思路|发任务/);
    // Stub only the host boundary. Real commands, selection and CAS writes run above it.
    await page.evaluate(({key,answer})=>{
      window.asked=[];
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,payload)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,payload);return true;
        },
        composeStudio:async request=>{
          window.asked.push(request);
          const {mode,noteId,revision,requestId}=request;
          return {mode,noteId,revision,requestId,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),raw:answer,stats:[],
            shape:{answer,title:'',area:'',document:'',assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]}};
        }
      };
    },{key,answer});
  }
  async function checkLayout(){
    if(page.viewportSize().width>=960){
      const pane=await page.locator('aside[aria-label="批注与对话"]').boundingBox();
      const paper=await page.locator('.qds-format-pane,.paperArea').boundingBox();
      assert.ok(pane&&paper&&pane.x+pane.width<=paper.x+1&&pane.height>500,'two columns share the available height');
    }
    const overflows=await page.locator('.qds-side-head,.qds-side-tabs,.qds-inspector,.qn-work,.qds-compose,.qds-citation').evaluateAll(nodes=>
      nodes.filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.scrollWidth,el.clientWidth]));
    assert.deepEqual(overflows,[]);
  }
  async function noteTools(kind){
    await open(kind,true);
    const direct=kind==='direct',initial=await read();
    const more=button(direct?'更多操作':'更多',page.locator(direct?'.qd-writing .top':'.qds-header'));
    if(direct){
      await chat.click();
      const intro=page.getByRole('tabpanel',{name:'对话'}).locator('.noteChatIntro');
      await field.waitFor();
      assert.equal(await page.locator('.promptArea [aria-label^="写作工具"]').count(),0);
      const channel=page.getByLabel('本轮频道');
      await channel.waitFor();
      const toolbar=page.getByRole('toolbar',{name:'文档工具栏'});
      for(const [name,mode] of [['找张照片','找照片'],['生成插画','生成插画'],['画流程图','流程图']]){
        await button('插入 · 添加组件',toolbar).click();
        await button(name,toolbar).click();
        await expectFocus(field);
        await button('清除工具 '+mode).click();
        await channel.waitFor();
      }
      assert.deepEqual(await requests(),[]);
      const size=page.getByRole('separator',{name:'调整对话宽度'});
      for(const compact of [false,true]){
        if(compact)for(let i=0;i<5;i++)await size.press('ArrowLeft');
        await intro.waitFor();
        assert.equal(await intro.getByRole('button').count(),0);
        const halo=intro.locator('canvas[aria-hidden=true]');
        const box=await halo.boundingBox(),bounds=await intro.boundingBox();
        assert.ok(box.width>=100&&Math.abs(box.height-box.width)<1);
        assert.ok(Math.abs(box.x+box.width/2-bounds.x-bounds.width/2)<1);
        assert.ok(await intro.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await shot(compact?'chat-compact':'chat-empty');
      }
      await size.dblclick();
      assert.deepEqual(await requests(),[]);
      await button('参考项目').press('Enter');
      await page.getByRole('dialog',{name:'项目与参考资料'}).waitFor();
      await page.keyboard.press('Escape');
      await more.click();
      await button('正文排版与附件').click();
    }
    await editor.waitFor();
    const head=page.locator('.qds-format-pane .qr-reading-page-head');
    assert.equal(await head.locator('.qr-note-when,.qr-note-place,time,.qds-contents-button,.qr-reply-trigger,.qr-note-calendar,[aria-label="查看笔记附件"]').count(),0);
    const toolbar=await page.locator('.qds-format-pane .qd-writer-bar').first().boundingBox();
    const titleRow=await head.boundingBox();
    assert.ok(titleRow.height<70&&Math.abs(toolbar.y-titleRow.y-titleRow.height)<8,'no empty metadata row above editor');
    await shot(kind+'-single-header');
    const extras=page.getByRole('group',{name:'笔记工具'});
    const pick=async name=>{
      await more.press('Enter');
      await button(name,extras).click();
      await extras.waitFor({state:'detached'});
    };
    await pick('查看日历');
    await button('关闭笔记日历').click();await expectFocus(more);
    await pick('文档目录');
    await button('收起目录').waitFor();await page.keyboard.press('Escape');await expectFocus(more);
    await pick('选择笔记日期时间');
    await page.getByRole('dialog',{name:'笔记日期时间'}).waitFor();await page.keyboard.press('Escape');
    await pick('查看笔记附件');
    await page.getByRole('table',{name:'笔记附件'}).getByText('接待清单.txt').waitFor();
    await button('关闭附件').click();await expectFocus(more);
    await pick('配置地点 · 未记录地点');
    await page.locator('dialog.qr-place-picker[open]').waitFor();await page.keyboard.press('Escape');
    await page.setViewportSize({width:760,height:880});
    await button('查看批注与任务').click();
    await field.fill('暂时不发送');
    assert.equal(await editor.isVisible(),false);
    await pick('查看日历');
    await button('关闭笔记日历').click();await expectFocus(more);
    await editor.waitFor();
    await button('查看批注与任务').click();
    assert.equal(await field.inputValue(),'暂时不发送');
    await field.fill('');
    await page.setViewportSize({width:1440,height:900});
    assert.deepEqual((await read()).attachments,initial.attachments);
    assert.equal((await read()).body,initial.body);
    assert.deepEqual(await requests(),[]);
    console.log('PASS',kind,'single title row, More tools, focus return, content and attachments preserved');
  }
  async function roundtrip(kind){
    await open(kind);
    await checkLayout();
    if(kind==='personal')await shot('empty');
    await field.fill(question);
    await list.press('ArrowRight');await expectFocus(chat);
    await chat.press('Home');await expectFocus(list);
    if(kind==='direct'){
      const block=page.locator('.bodyContent [data-focus]').filter({hasText:line}).first();
      await select(line,block);
      await button('跟进选段').waitFor();
      await button('给选段加批注').click();
    }else{
      await editor.waitFor();
      assert.equal(await button('查看批注与任务').count(),0);
      assert.equal(await button('整理成').count(),1);
      await chat.click();
      // A late frame from the sidebar must not take focus from a newer edit.
      assert.ok(await field.evaluate(async el=>{
        document.querySelector('.qds-comment-entry').click();
        el.focus();
        await new Promise(requestAnimationFrame);
        return document.activeElement===el;
      }),'the chat caret stays in place after reopening the sidebar');
      assert.equal(await field.inputValue(),question);
      await select(line);
      await button('跟进选段').waitFor();
      await button('将选段带到对话').waitFor();
      await shot('selection');
      await button('将选段带到对话').click();
      await expectFocus(field);
      await button('移除原文引用').click();
      assert.equal(await field.inputValue(),question);
      await list.click();
      await select(line);
      await button('给选段加批注').waitFor();
      await button('添加批注').click();
    }
    await expectFocus(input);
    assert.equal(await work.locator('blockquote').first().innerText(),line);
    assert.equal(await field.isVisible(),false);
    await input.fill(annotation);
    await chat.click();
    assert.equal(await field.inputValue(),question);
    await chat.press('ArrowLeft');
    await expectFocus(list);
    assert.equal(await input.inputValue(),annotation);
    await input.press('Enter');
    await button('带到对话').waitFor();
    const pin=page.locator('.qn-comment-pin').first();
    await pin.waitFor();
    await page.waitForFunction(()=> {
      const p=document.querySelector('.qd-writer-content p')?.getBoundingClientRect();
      const pin=document.querySelector('.qn-comment-pin')?.getBoundingClientRect();
      return p&&pin&&Math.abs((p.top+p.bottom-pin.top-pin.bottom)/2)<6;
    });
    assert.equal((await read()).annotations[0].selection.quote,line);
    await shot(kind+'-annotation');
    await button('带到对话').click();
    await expectFocus(field);
    assert.deepEqual(await requests(),[]);
    assert.equal(await field.inputValue(),question);
    const cite=page.locator('[data-slot="prompt-box"] .qds-citation');
    assert.ok((await cite.innerText()).includes(line));
    assert.ok((await cite.innerText()).includes(annotation));
    await checkLayout();
    await shot(kind+'-cite');
    await field.press('Enter');
    await button('存为批注').waitFor();
    const sent=await requests();
    assert.equal(sent.length,1);
    assert.equal(sent[0].question,question);
    assert.ok(sent[0].context.includes(annotation)&&sent[0].context.includes(line));
    assert.equal(await field.inputValue(),'');
    assert.equal(await cite.count(),0);
    await shot(kind+'-reply');
    await button('存为批注').click();
    await expectFocus(input);
    assert.equal((await read()).annotations.length,1);
    assert.equal(await input.inputValue(),answer);
    const edited='第一组先看演示，再进亲子工坊。';
    await input.fill(edited);
    await button('保存批注').click();
    await button('原对话').waitFor();
    const saved=await read();
    assert.equal(saved.annotations.length,2);
    assert.equal(saved.annotations[1].text,edited);
    assert.equal(saved.annotations[1].turnId,saved.studio.turns[0].id);
    assert.equal(saved.annotations[1].selection.quote,line);
    assert.equal(saved.body,body);
    await button('原对话').click();
    await button('查看批注').click();
    await work.getByText(edited,{exact:true}).first().waitFor();
    assert.equal((await read()).annotations.length,2);
    await open();
    await chat.click();
    await button('查看批注').click();
    await work.getByText(edited,{exact:true}).first().waitFor();
    await checkLayout();
    await shot(kind+'-saved');
    await button('原对话').click();
    await page.locator('.qds-citation button').first().click();
    await work.getByText(annotation,{exact:true}).first().waitFor();
    await button('收起侧栏').click();
    await work.waitFor({state:'hidden'});
    await button('查看批注与任务').click();
    await work.waitFor();
    await select('材料预算');
    await button('给选段加批注').waitFor();
    await page.keyboard.press('Control+Shift+M');
    await expectFocus(input);
    assert.equal(await work.locator('.qn-work-annotation blockquote').innerText(),'材料预算');
    await input.press('Escape');
    assert.equal((await read()).annotations.length,2);
    for(const width of [1920,960,760]){
      await page.setViewportSize({width,height:760});
      if(width===760){
        await button('查看批注与任务').click();
        await work.waitFor();
        assert.equal(await editor.isVisible(),false);
      }
      await checkLayout();
      await shot(kind+'-'+width);
    }
    await page.setViewportSize({width:1440,height:900});
    console.log('PASS',kind,'sidebar, selection, annotation, Chat, edited reply, reopen, reverse links and compact view');
  }
  async function schedule(){
    const id=await page.evaluate(({key,body})=>{
      const day=new Intl.DateTimeFormat('sv-SE').format(new Date()),at=new Date().toISOString();
      const note={id:'schedule-note-'+day+'-demo',title:'日程待办 · '+day,body,revision:1,createdAt:at,updatedAt:at,
        attachments:[],history:[],expansions:[],todos:[{id:'check',lineIndex:4,text:body.split('\n')[4],
          dueAt:new Date(day+'T14:00:00').toISOString(),createdAt:at}]};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
      return note.id;
    },{key,body});
    await page.reload();
    await button(/查看日程原文|^日程笔记$/).first().click();
    await work.waitFor();
    await work.getByRole('region',{name:'本篇日程'}).waitFor();
    assert.equal((await read()).id,id);
    assert.equal(await list.getAttribute('aria-selected'),'true');
    assert.doesNotMatch(await work.innerText(),/底图|地图|发任务|提问|理思路|记灵感/);
    await select('材料预算');
    await button('给选段加批注').waitFor();
    await button('查看批注与任务').click();
    await expectFocus(input);
    assert.equal(await work.locator('.qn-work-annotation blockquote').innerText(),'材料预算');
    await input.fill('请核对单价。');
    await input.press('Enter');
    await button('带到对话').waitFor();
    await field.fill('讨论草稿');
    await chat.click();await list.click();
    assert.equal(await field.inputValue(),'讨论草稿');
    assert.equal((await read()).todos.length,1);
    assert.equal((await read()).body,body);
    assert.equal((await read()).studio,undefined);
    console.log('PASS daily note from home keeps agenda, header selection, private notes and unsent Chat separate');
  }
  try {
    await page.goto(url);
    await button('帮你记').waitFor();
    await noteTools('direct');
    await noteTools('personal');
    await roundtrip('personal');
    await roundtrip('direct');
    await schedule();
    assert.deepEqual(errors,[]);
  } catch(error){await shot('failure');throw error}
});
