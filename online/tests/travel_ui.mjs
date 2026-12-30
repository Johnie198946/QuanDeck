// Optional Playwright leg of travel_interop.mjs. Use fresh browser contexts,
// a temporary server database, synthetic photos and signed-out clients.
import assert from 'node:assert/strict';
import {homedir} from 'node:os';

export async function exercise(question,ask,holiday=false){
  const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
  const browser=await chromium.launch(process.platform==='darwin'
    ?{executablePath:homedir()+'/.codex/browser-tests/chromium'}:{});
  const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
  const key='quandeck.personal-knowledge.v1';
  const errors=[];
  try{
    for(const index of [0,1]){
      const context=await browser.newContext({viewport:{width:index?1280:1512,height:940},locale:'zh-CN'});
      try{
      const page=await context.newPage();
      page.setDefaultTimeout(25000);
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
      const shot=async name=>{
        if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+
          (holiday?'/holiday-':'/catalog-')+index+'-'+name+'.png',animations:'disabled'});
      };
      const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes?.[0]?.studio?.turns,key);
      await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      await page.exposeFunction('hostCompose',async rendered=>{
        try{return await ask(rendered,index)}catch(e){console.error(e.message);throw e}
      });
      await page.goto(origin,{waitUntil:'domcontentloaded'});
      const entry=page.getByLabel('写下想法',{exact:true});
      await entry.waitFor({timeout:75000}).catch(async e=>{console.error(errors.slice(0,3));await shot('entry');throw e});
      await page.evaluate(k=>{
        const read=()=>localStorage.getItem(k);
        window.quandeckDesktop={
          readKnowledge:async()=>read(),
          compareKnowledge:async(before,after)=>{
            if(read()!==before)return false;
            localStorage.setItem(k,after);return true;
          },
          prepareTravelIdeas:async()=>{},onNoteAnswerProgress:()=>()=>{},
          googleNoteMapFrame:async()=>{throw Error('测试未配置地图')},
          travelPicture:async()=>'data:image/svg+xml,'+encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#beded7"/></svg>'),
          loadIdeaAlbum:async input=>({...input,photos:[]}),
          composeStudio:input=>window.hostCompose({input,note:JSON.parse(read()).notes.find(n=>n.id===input.noteId)}),
        };
      },key);
      try{
        await entry.fill(index?(holiday?'春节去日本，推荐几个景点':'我想去泰国大城府和曼谷，看高棉式古建筑'):question);
        await entry.press('Enter');
        if(holiday){
          const savedAt=i=>page.waitForFunction(({key,i})=>JSON.parse(localStorage.getItem(key))?.notes?.[0]?.studio?.turns[i]?.result,{key,i});
          await savedAt(0);
          const current=(await read())[0].result;
          assert.equal(current.catalog[index?'reused':'saved'],3);
          assert.ok(current.shape.profiles.every(p=>p.photos.length===1),'all three public images must survive the client round trip');
          const label=index?'从共享地点库取回 3 张卡片':'共享地点库已新增或补全 3 张公开卡片';
          await page.getByText(label,{exact:true}).first().waitFor();
          const tiles=page.locator('.qds-ideas .qds-tile');
          await tiles.nth(2).waitFor();
          assert.equal(await tiles.count(),3);
          for(const tile of await tiles.all())await tile.locator('img[data-ready]').first().waitFor();
          if(index){
            assert.deepEqual(current.stats,[]);
            assert.doesNotMatch(JSON.stringify(current),/私人|仅供本次笔记/);
            const fav=page.getByRole('button',{name:'想去 · 白湾运河',exact:true}).first();
            await fav.press('Enter');
            await page.getByRole('button',{name:'取消想去 · 白湾运河',exact:true}).first().waitFor();
            await page.locator('.qds-more-ideas').first().click();
            await savedAt(1);
            const more=(await read())[1].result;
            assert.equal(more.catalog.saved,1);
            assert.deepEqual(more.shape.places.map(r=>r[1]),['绿野塔']);
            await tiles.nth(3).waitFor();
            assert.equal(await tiles.count(),4);
          }
          await shot('ideas');
          await page.getByRole('tab',{name:'探索',exact:true}).click();
          await page.locator('.qds-explore .qds-tile').nth(index?3:2).waitFor();
          await shot('explore');
          const saved=await read();
          await page.reload({waitUntil:'domcontentloaded'});
          await page.getByRole('navigation',{name:'主导航'}).waitFor();
          assert.deepEqual(await read(),saved);
          continue;
        }
        const checkCards=async scope=>{
          const tiles=page.locator(scope+' .qds-tile');
          await tiles.nth(1).waitFor();
          assert.equal(await tiles.count(),2);
          for(const tile of await tiles.all()){
            await tile.locator('img[data-ready]').first().waitFor();
            const body=await tile.innerText();
            assert.match(body,/沿庭院绕行/);
            assert.match(body,/普通成人 60 THB/);
            assert.match(body,/08:00–17:00/);
            if(index){
              assert.match(body,/高棉式的层叠雕饰/);
              assert.doesNotMatch(body,/私人/);
            }
          }
        };
        await checkCards('.qds-ideas');
        const first=(await read())[0].result;
        assert.equal(first.catalog[index?'reused':'saved'],2);
        if(index)await page.locator('.qds-author').getByText('共享地点库',{exact:true}).first().waitFor();
        await shot('ideas');
        await page.getByRole('tab',{name:'探索',exact:true}).click();
        await checkCards('.qds-explore');
        if(index){
          // The active trip composer owns follow-ups while Explore is open.
          const explore=page.getByLabel('继续梳理',{exact:true});
          await explore.fill('曼谷和大城，推荐高棉风格建筑');
          await explore.press('Enter');
          await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[1]?.result,key);
          assert.equal((await read())[1].result.catalog.reused,2);
          await checkCards('.qds-explore');
        }
        await shot('explore');
        await page.getByRole('button',{name:'查看银湾塔',exact:true}).click();
        const sheet=page.locator('.qds-place-sheet');
        await sheet.locator('.qds-sources summary').first().click();
        await sheet.locator('a[href="https://guide.example.org/place-0"]').first().waitFor();
        if(index)assert.match(await sheet.innerText(),/地点库收录于/);
        await shot('detail');
        await page.getByRole('button',{name:'关闭详情',exact:true}).click();
        const saved=await read();
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByRole('navigation',{name:'主导航'}).waitFor();
        assert.deepEqual(await read(),saved);
      }catch(error){
        console.error(errors.slice(0,3));
        await shot('error');
        console.error((await page.locator('body').innerText()).slice(-900));
        throw error;
      }
      }finally{await context.close()}
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
}
