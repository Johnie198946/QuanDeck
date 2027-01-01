import assert from 'node:assert/strict';
import {assertTaskCheck} from './fixtures/task-check.mjs';
import {createTripGuideReader} from '../desktop/app/trip-guide.mjs';
import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
await withIsolatedContexts(async newContext=>{
  const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
  const key='quandeck.personal-knowledge.v1';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const calls=[];
  const read=createTripGuideReader({resolve:async()=>[{address:'8.8.8.8',family:4}],fetchPage:async(url,_,signal,image)=>{
    if(image)return {bytes:Buffer.concat([png,Buffer.from(url.pathname)])};
    calls.push(url.pathname);
    if(url.hostname==='xhslink.com')return {text:'<meta property="og:title" content="京都 - 小红书">'+
      '<meta property="og:description" content="① 星桥寺：门口有花。 ② 竹林小院：参观庭园。 ③ 水车屋：在林间散步。">'+
      '<meta property="og:image" content="https://image.xhscdn.com/a.jpg"><meta property="og:image" content="https://image.xhscdn.com/b.jpg">'};
    if(url.pathname==='/bad')return {text:'<title>安全验证</title>'};
    if(url.pathname==='/slow')await new Promise(done=>setTimeout(done,1400));
    return {text:'<article><h1>'+(url.pathname==='/slow'?'旧链接':'海湾散步攻略')+'</h1><p>从小巷走到灯塔。</p><p>黄昏看日落。</p><img src="/a.jpg"><img data-src="/b.jpg"></article>'};
  }});
  let context;
  try {
    context=await newContext({viewport:{width:1360,height:860},locale:'zh-CN'});
    const page=await context.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>console.error(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.exposeFunction('guideReader',(url,mode)=>read(url,mode,41));
    const button=(name,parent=page)=>parent.getByRole('button',{name,exact:true}).first();
    const open=async()=>{
      await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
      await button('海湾三站').click();
      await page.getByRole('tab',{name:'行程',exact:true}).click();
    };
    await page.goto(origin);
    await page.getByRole('navigation',{name:'主导航'}).waitFor();
    await page.evaluate(async k=>{
      const {newStudio}=await import('/src/data/studioStore.ts');
      const {newTripDay}=await import('/src/data/tripPlan.ts');
      const at=new Date().toISOString();
      const note={id:'trip-guide',title:'海湾三站',body:'原稿',revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
        studio:{...newStudio('海湾',true),trip:{destination:'海湾',days:1,when:'六月'}},
        projectTripPlan:{title:'海湾三站',revision:2,ideas:[],days:[newTripDay('出发')]}};
      localStorage.setItem(k,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    },key);
    await page.reload();await open();
    await page.evaluate(k=>{
      const files=new Map();window.asks=0;
      window.quandeckDesktop={readTripGuide:window.guideReader,readKnowledge:async()=>localStorage.getItem(k),
        compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
        onNoteAnswerProgress:()=>()=>{},composeStudio:async()=>{window.asks++;throw Error('unexpected agent')},
        saveAttachment:async(_,f)=>{const id=crypto.randomUUID();files.set(id,f.bytes);return {id,name:f.name,type:f.type,size:f.bytes.byteLength}},
        readKnowledgeImage:async(_,id)=>new Uint8Array(files.get(id)),removeAttachment:async(_,id)=>files.delete(id)};
      window.countFiles=()=>files.size;
    },key);
    const modal=page.getByRole('dialog',{name:'添加素材'});
    const url=modal.getByLabel('网页链接');
    const prompt=page.getByLabel('继续梳理',{exact:true});
    await prompt.fill('https://travel.example.org/bad');
    await prompt.press('Enter');
    await url.waitFor();
    assert.equal(await url.inputValue(),'https://travel.example.org/bad');
    await button('重新读取',modal).waitFor();
    await url.fill('https://travel.example.org/slow');await page.waitForTimeout(480);
    await url.fill('https://travel.example.org/guide');
    await modal.getByText('海湾散步攻略').waitFor();
    await page.waitForTimeout(1200);
    assert.equal(await modal.getByRole('img').count(),2);
    assert.match(await modal.innerText(),/海湾散步攻略/);
    assert.doesNotMatch(await modal.innerText(),/Agent|旧链接/);
    if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/guide.png'});
    await button('保存攻略',modal).click();
    const card=page.locator('.qds-original-open').filter({hasText:'海湾散步攻略'}).first();
    await card.click();
    const reader=page.getByRole('dialog',{name:'素材原件'});
    await reader.getByText(/黄昏看日落/).waitFor();
    await page.waitForFunction(()=>document.querySelectorAll('.qds-original-reader img[src^="blob:"]').length===2);
    assert.doesNotMatch(await reader.innerText(),/Agent/);
    await page.keyboard.press('Escape');
    await page.getByRole('tab',{name:'行程',exact:true}).click();
    assert.equal(await page.getByLabel('搜索旅行地点',{exact:true}).count(),0);
    await button('添加素材',page.locator('.qds-chat')).click();
    await url.fill('https://travel.example.org/guide');
    await modal.getByText('海湾散步攻略').waitFor();
    await button('保存攻略',modal).click();
    await modal.getByText(/已导入/).waitFor();
    const result=await page.evaluate(k=>({note:JSON.parse(localStorage.getItem(k)).notes[0],asks:window.asks,files:window.countFiles()}),key);
    assert.equal(result.asks,0);assert.equal(result.files,2);assert.equal(result.note.studio.collected.length,1);
    assert.equal(result.note.body,'原稿');assert.equal(result.note.studio.turns.length,0);
    assert.equal(result.note.studio.collected[0].body,'从小巷走到灯塔。\n黄昏看日落。');
    assert.equal(result.note.attachments.length,2);
    console.log('PASS',calls,'two local images, title, body, retry, stale response, duplicate rollback, zero Agent calls');
    await url.fill('京都散步 https\\://xhslink.com/o/synthetic-guide 先复制再打开【小红书】');
    await modal.getByText('星桥寺',{exact:true}).waitFor();
    await button('选图 · 星桥寺',modal).click();
    await button('星桥寺 · 第 2 张',modal).click();
    await modal.getByRole('checkbox',{name:'保存地点 · 竹林小院'}).uncheck();
    const choices=modal.getByRole('checkbox',{name:/保存地点 · /});
    assert.equal(await choices.count(),3);
    await Promise.all([true,false,true].map((checked,i)=>assertTaskCheck(choices.nth(i),checked)));
    await assertTaskCheck(button('星桥寺 · 第 1 张',modal),true);
    await assertTaskCheck(button('星桥寺 · 第 2 张',modal),false);
    const last=modal.getByRole('checkbox',{name:'保存地点 · 水车屋'});
    await last.press('Space');
    assert.equal(await button('智能配图',modal).isDisabled(),true);
    await last.press('Space');
    assert.equal(await button('智能配图',modal).isEnabled(),true);
    await assertTaskCheck(last,true);
    assert.equal(await modal.locator('article[data-matching],.qd-agent-halo').count(),0);
    if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/guide-cards.png'});
    await button('保存攻略和 2 张卡片',modal).click();
    await modal.waitFor({state:'hidden'});
    const saved=await page.evaluate(k=>({note:JSON.parse(localStorage.getItem(k)).notes[0],asks:window.asks,files:window.countFiles()}),key);
    assert.equal(saved.asks,0);
    assert.equal(saved.files,4);
    assert.equal(saved.note.attachments.length,4);
    const post=saved.note.studio.collected[0],places=saved.note.studio.userPlaces;
    assert.deepEqual(places.map(p=>p.name),['星桥寺','水车屋']);
    assert.deepEqual(post.placeKeys,places.map(p=>p.key));
    assert.deepEqual(places[0].capture.album.photos.map(p=>p.fileId),post.guide.imageIds.slice(0,1));
    assert.deepEqual(places[1].capture.album.photos.map(p=>p.fileId),post.guide.imageIds);
    assert.deepEqual(saved.note.studio.favorites,[]);
    assert.deepEqual(saved.note.projectTripPlan,result.note.projectTripPlan);
    await page.reload();
    await open();
    assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.userPlaces,key),places);
    console.log('PASS article and selected cards reference one gallery, reopen without implicit favorite, scheduling or Agent calls');
  } catch(error){
    console.error(await context?.pages()[0]?.locator('body').innerText().catch(()=>''));throw error;
  }
});
