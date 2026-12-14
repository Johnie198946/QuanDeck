import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:'chrome',headless:true});
const key = 'quandeck.personal-knowledge.v1';
try {
  const page = await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(8000);
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(key => {
    if (!localStorage.getItem(key)) {
      const at = new Date().toISOString();
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[
        {id:'route',title:'行前调研',body:'比较机场交通预算。',createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
      ]}));
    }
    let data;
    window.turns = [];
    window.enableSelectionAccessCalls = 0;
    window.quandeckDesktop = {
      bootstrap:async () => {
        const {localDataSource} = await import('/src/data/repository.ts');
        data = localDataSource;
        return {};
      },
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      externalSelectionAccessibility: async prompt => {
        if (prompt) window.enableSelectionAccessCalls++;
        return !!window.enableSelectionAccessCalls;
      },
      onStorageError:() => () => {},
      onNavigate:() => () => {},
      onSnapshot:fn => data.subscribe(fn),
      command:(name,args) => data[name](...args),
      onExternalCollect:fn => {
        window.collect = fn;
        return () => { if (window.collect === fn) delete window.collect; };
      },
      readKnowledge:async () => localStorage.getItem(key),
      compareKnowledge:async (before,next) => {
        if (localStorage.getItem(key) !== before) return false;
        localStorage.setItem(key,next);
        return true;
      },
      expandKnowledge:async turn => {
        window.turns.push(turn);
        if (window.turns.length === 1) throw Error('测试连接暂时不可用');
        return {answer:'## 内容概要\n\n- 记录了 **机场列车** 票价。\n\n## 对本篇笔记的意义\n\n可用于 **比较交通预算**。',sourceIds:[turn.noteId]};
      },
    };
  },key);
  await page.goto(origin);
  await page.waitForFunction(() => typeof window.collect === 'function');
  const picker = page.getByRole('dialog',{name:'收藏到笔记'});
  const notes = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).notes,key);
  const capture = text => page.evaluate(text => window.collect({text}),text);
  await capture('取消的内容');
  await picker.getByRole('searchbox',{name:'搜索笔记'}).waitFor();
  assert.equal(await picker.evaluate(el=>el.classList.contains('qmr-frame')),true);
  assert.equal(await picker.getByRole('searchbox',{name:'搜索笔记'}).evaluate(el=>el===document.activeElement),true);
  assert.equal(await picker.getByRole('button',{name:'新建笔记'}).evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');

  await picker.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal((await notes()).length,1);
  await capture('机场列车票价为 15 元。');
  await picker.getByRole('searchbox',{name:'搜索笔记'}).fill('行前');
  await picker.getByRole('button',{name:'行前调研'}).click();
  const answer = page.getByRole('dialog',{name:'选段回答'});
  await answer.getByText('测试连接暂时不可用').waitFor();
  assert.equal((await notes())[0].body,'比较机场交通预算。\n\n机场列车票价为 15 元。');
  await answer.getByRole('button',{name:'重试提问'}).click();
  await answer.getByRole('heading',{name:'对本篇笔记的意义'}).waitFor();
  await answer.getByRole('button',{name:'在批注中继续'}).click();
  await page.locator('.qn-comment-card[data-active=true] [data-answer-highlight]').first().waitFor();
  const existing = (await notes())[0];
  assert.equal(existing.expansions.length,1);
  assert.equal(existing.expansions[0].selection.quote,'机场列车票价为 15 元。');
  assert.equal(existing.body.split('机场列车票价为 15 元。').length,2);

  await capture('交通资料摘录\n公交每十分钟一班。');
  await picker.getByRole('button',{name:'新建笔记'}).click();
  await answer.getByRole('heading',{name:'内容概要'}).waitFor();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).notes.length === 2,key);
  const created = (await notes()).find(note => note.id !== 'route');
  assert.equal(created.title,'交通资料摘录');
  assert.equal(created.body,'交通资料摘录\n公交每十分钟一班。');
  const turns = await page.evaluate(() => window.turns.map(({notePurpose,noteId}) => [notePurpose,noteId]));
  assert.deepEqual(turns,[['external-collect','route'],['external-collect','route'],['external-collect',created.id]]);
  await answer.getByRole('button',{name:'在批注中继续'}).click();
  await page.evaluate(async()=>{
    const image=document.createElement('canvas');
    image.width=image.height=16;
    image.getContext('2d').fillRect(0,0,16,16);
    const png=await new Promise(resolve=>image.toBlob(resolve,'image/png'));
    window.quandeckDesktop.saveAttachment=async(project,file)=>{
      if(project!=='personal-knowledge' || file.type!=='image/png')throw Error('invalid image attachment');
      return {id:'saved-external-image',name:file.name,type:file.type,size:file.bytes.byteLength};
    };
    window.collect({image:await png.arrayBuffer()});
  });
  await picker.getByRole('img',{name:'待收藏的图片'}).waitFor();
  await picker.getByRole('button',{name:'行前调研'}).click();
  await picker.waitFor({state:'hidden'});
  const withImage=(await notes()).find(note=>note.id==='route');
  assert.ok(withImage.body.includes('![收藏图片](attachment:saved-external-image)'));
  assert.equal(withImage.attachments[0].type,'image/png');
  assert.equal(await page.evaluate(()=>window.turns.length),3);
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await page.getByRole('button',{name:'工具授权',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'我的设置'});
  await settings.getByText('辅助功能权限未开启',{exact:true}).waitFor();
  await settings.getByRole('button',{name:'启用辅助功能',exact:true}).click();
  await settings.getByText('辅助功能权限已开启',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.enableSelectionAccessCalls),1);
  const toolbarPage = await browser.newPage({viewport:{width:156,height:56}});
  await toolbarPage.addInitScript(() => {
    window.quandeckDesktop = {collectExternalToolbar:async () => { window.toolbarClicked = true; }};
  });
  await toolbarPage.goto(origin + '/?selection-toolbar=1');
  const collectButton = toolbarPage.getByRole('toolbar',{name:'端外选段操作'}).getByRole('button',{name:'收藏到笔记'});
  await collectButton.waitFor();
  assert.equal(await collectButton.evaluate(button => getComputedStyle(button).backgroundColor),'rgb(36, 38, 34)');
  assert.equal(await toolbarPage.locator('body').evaluate(body => getComputedStyle(body).backgroundColor),'rgba(0, 0, 0, 0)');
  await collectButton.click();
  await toolbarPage.waitForFunction(() => window.toolbarClicked === true);
} finally { await browser.close(); }
