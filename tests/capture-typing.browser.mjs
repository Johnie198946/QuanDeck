// Exercise the shared capture form with real Chromium composition events.
// Only the desktop bridge is simulated. Keep its replies controllable.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const knowledge='quandeck.personal-knowledge.v1';
const phrase='我想去杭州，计划';
for(const reducedMotion of ['no-preference','reduce']){
  await withIsolatedPage({viewport:{width:1440,height:872},locale:'zh-CN',reducedMotion},async page=>{
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
    await page.routeWebSocket(/.*/,()=>{});
    await openWorkspace(page,url);
    const home=page.locator('.qds-start.compact');
    const field=home.getByLabel('写下想法',{exact:true});
    await field.click();
    const cdp=await page.context().newCDPSession(page);
    await field.evaluate((el,key)=>{
      const values=new Map();
      const log=window.captureLog={async:[],sync:[],sent:[],prepare:[],heights:0};
      const measure=Object.getOwnPropertyDescriptor(Element.prototype,'scrollHeight').get;
      Object.defineProperty(el,'scrollHeight',{get(){log.heights++;return measure.call(this)}});
      const seal=(name,value)=>{
        const token='qdv1:sample:'+values.size;
        values.set(name+token,value);
        return token;
      };
      const read=name=>values.get(name+sessionStorage.getItem(name));
      window.draft=scope=>{
        const raw=read('quandeck.pending-capture.v1.'+scope);
        return raw?JSON.parse(raw):null;
      };
      const unexpected=async()=>{log.sent.push(1);throw Error('unexpected request')};
      window.quandeckDesktop={
        platform:'darwin',
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);
          return true;
        },
        onNoteAnswerProgress:()=>()=>{},
        prepareConversation:async(_project,kind)=>{log.prepare.push(kind)},
        composeStudio:unexpected,askWorkspaceChat:unexpected,answerNote:unexpected,
        protectDraft(op,name,value){
          if(op==='open')return values.get(name+value)??null;
          if(name.startsWith('quandeck.pending-capture.'))log.sync.push(JSON.parse(value).text);
          return seal(name,value);
        },
        async sealDraft(name,value){
          log.async.push(JSON.parse(value).text);
          if(window.hold)await new Promise(resolve=>{window.finish=resolve});
          if(window.fail)throw Error('busy');
          return seal(name,value);
        },
      };
    },knowledge);
    const draft=(scope='home')=>page.evaluate(scope=>window.draft(scope),scope);
    const log=()=>page.evaluate(()=>window.captureLog);
    const compose=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    const insert=text=>cdp.send('Input.insertText',{text});
    const commitKey=()=>field.dispatchEvent('keydown',{key:'Enter',isComposing:true,keyCode:229});
    const release=()=>page.evaluate(()=>{window.hold=false;window.finish()});
    const nav=page.getByRole('navigation',{name:'主导航'});
    const back=async()=>{await nav.getByRole('button',{name:'首页',exact:true}).click();await field.waitFor()};
    const pick=home.getByLabel('更改本次操作');
    const primary=home.locator('.qds-capture-action button');
    const oneLine=await field.evaluate(el=>el.offsetHeight);
    for(const text of ['w','wo','wox','woxiang'])await compose(text);
    assert.equal(await field.inputValue(),'woxiang');
    await commitKey();
    assert.equal(await draft(),null);
    assert.deepEqual((await log()).async,[]);
    assert.deepEqual((await log()).prepare,[]);
    await insert('我想');
    for(const text of ['q','qu','quhangzhou'])await compose(text);
    assert.equal((await draft()).text,'我想');
    assert.deepEqual((await log()).async,['我想']);
    await insert('去杭州');
    await insert('，计划');
    assert.equal(await field.inputValue(),phrase);
    assert.equal(await primary.innerText(),'探索地点');
    await home.getByRole('button',{name:'调整旅行条件'}).waitFor();
    assert.equal((await draft()).text,phrase);
    assert.deepEqual((await log()).async,['我想','我想去杭州',phrase]);
    assert.deepEqual((await log()).sync,[]);
    if(await page.evaluate(()=>CSS.supports('field-sizing','content')))assert.equal((await log()).heights,0);

    await page.waitForFunction(()=>window.captureLog.prepare.includes('dialogue'));
    assert.deepEqual((await log()).prepare,['dialogue']);
    // Cancelling a composition leaves the confirmed text and draft unchanged.
    await compose('jin');
    await compose('');
    assert.equal(await field.inputValue(),phrase);
    assert.equal((await draft()).text,phrase);
    await field.evaluate(el=>el.setSelectionRange(3,5));
    await compose('suzhou');
    await insert('苏州');
    assert.equal(await field.evaluate(el=>el.selectionStart),5);
    assert.equal((await draft()).text,'我想去苏州，计划');
    await field.press('Shift+Enter');
    await insert('第二天看展\n第三天返程');
    assert.ok(await field.evaluate(el=>el.offsetHeight)>oneLine);
    await field.fill(phrase);
    assert.equal(await field.evaluate(el=>el.offsetHeight),oneLine);

    // Do not block further edits on a slow bridge. Flush exactly the newest
    // confirmed value before hide and ignore the old completion.
    await page.evaluate(()=>{window.hold=true});
    await insert('周六');
    await insert('出发');
    assert.equal((await draft()).text,phrase);
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.equal((await draft()).text,phrase+'周六出发');
    await release();
    assert.equal((await draft()).text,phrase+'周六出发');
    await page.evaluate(()=>{window.fail=true});
    await field.fill('展览备忘');
    await home.getByText('暂存本页',{exact:true}).waitFor();
    assert.equal((await draft()).text,phrase+'周六出发');
    await page.evaluate(()=>{window.fail=false});
    await field.blur();
    assert.equal((await draft()).text,'展览备忘');
    await home.getByText('暂存本页',{exact:true}).waitFor({state:'hidden'});

    // Starting a new capture from the notes page owns a different key.
    await home.getByRole('button',{name:'打开帮你记'}).click();
    const notes=page.locator('.qds-start:not(.compact)');
    const other=notes.getByLabel('写下想法',{exact:true});
    await other.fill(phrase);
    const channel=notes.getByLabel('本轮频道',{exact:true});
    assert.match(await channel.locator('option').first().textContent(),/旅行规划/);
    await channel.selectOption('research');
    await other.focus();
    await compose('kan');
    await insert('看展');
    assert.equal(await channel.inputValue(),'research');
    assert.equal((await draft('notes')).text,phrase+'看展');
    assert.equal((await draft('notes')).channel,'research');
    await back();
    assert.equal(await field.inputValue(),'展览备忘');

    // Clearing and successful creation must both retire earlier requests.
    await page.evaluate(()=>{window.hold=true});
    await field.fill('清空前');
    await field.fill('');
    await release();
    assert.equal(await draft(),null);
    await field.fill('展览');
    await pick.selectOption('record');
    await field.focus();
    await page.evaluate(()=>{window.hold=true});
    await compose('jilu');
    await commitKey();
    await insert('记录');
    assert.equal(await primary.innerText(),'记下');
    await field.press('Enter');
    await page.getByLabel('正文段落 1',{exact:true}).waitFor();
    await release();
    assert.equal(await draft(),null);
    await back();
    assert.equal(await field.inputValue(),'');
    const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes,knowledge);
    assert.deepEqual(saved.map(n=>n.title),['展览记录']);
    assert.deepEqual((await log()).sent,[]);
    assert.deepEqual(errors,[]);
    await cdp.detach();
    console.log('OK',reducedMotion,'composition, travel, sizing, recovery, entry isolation and immediate Enter');
  });
}
