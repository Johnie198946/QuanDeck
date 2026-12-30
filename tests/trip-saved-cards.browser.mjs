// Real composer, Agent receipt, recovery gate and both travel surfaces. Use
// only public test fixtures, including when re-opening an earlier notebook.
import assert from 'node:assert/strict';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {createHash} from 'node:crypto';
import {loadReferencePicture} from '../desktop/app/card-pictures.mjs';
import {createOnlineClient} from '../desktop/app/online-client.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {restoreTripCards} from '../desktop/app/travel-agent-first.mjs';
import {createRecommendationCatalog} from '../desktop/app/travel-recommendations.mjs';
import {fixtureCatalog} from './fixtures/atlas/catalog.mjs';
import {batches} from './fixtures/atlas/publications.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const live=process.env.QUANDECK_TEST_LIVE_ATLAS==='1';
const seed='春节去日本玩11天，香港大阪往返，想去京都、滑雪和温泉，有哪些地方可以去？';
const first=[['京都岚山','日本·京都府·京都市','自然','嵐山'],['清水寺','日本·京都府·京都市','寺庙','清水寺'],
  ['城崎温泉','日本·兵库县·丰冈市','温泉','城崎温泉']];
if(live)first.push(
  ['神锅高原滑雪场','日本·兵库县·丰冈市','滑雪','アップかんなべ'],
  ['琵琶湖山谷','日本·滋贺县·大津市','滑雪','びわ湖バレイ'],
  ['雄琴温泉','日本·滋贺县·大津市','温泉','おごと温泉'],
  ['平汤温泉滑雪场','日本·岐阜县·高山市','滑雪','平湯温泉スキー場'],
  ['平汤之森','日本·岐阜县·高山市','温泉','ひらゆの森']);
const next=[['白川乡合掌村','日本·岐阜县·白川村','街区','白川郷'],['高山阵屋','日本·岐阜县·高山市','展馆','高山陣屋']];
if(live)first.push(next.shift());
let cold=!live;
const catalog=live?createOnlineClient({fetcher:fetch}).travelCatalog():{search(keys,signal){
  if(cold){
    cold=false;
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  }
  return keys.includes(batches[0][0].key)?{items:batches.flat()}:fixtureCatalog.search(keys,signal);
}};

await withIsolatedPage({viewport:{width:1440,height:892},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(14000);
  const errors=[],reads=[],calls=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  // Finish the native read between starting HTTPS and receiving its error.
  // The shared pending entry will already be gone when the error arrives.
  const fallbacks=[];
  if(live)await page.exposeFunction('loadPublicPhoto',async url=>{
    assert.match(url,/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[a-f0-9]{64}\.(jpg|png|webp)$/);
    const data=await loadReferencePicture(url);
    const hash=createHash('sha256').update(Buffer.from(data.split(',')[1],'base64')).digest('hex');
    assert.equal(hash,url.split('/').at(-1).split('.')[0]);
    return data;
  });
  await page.route('https://www.t-react.com/quandeck/v1/travel/media/**',async route=>{
    fallbacks.push(route.request().url());
    await page.evaluate(async()=>{
      window.releaseThumbnail?.();
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    await route.abort();
  });
  await page.exposeFunction('lookupSaved',async(input,saved)=>{
    assert.equal(input.question,'');
    assert.equal(input.requestId,saved.result.requestId);
    reads.push(input.requestId);
    return restoreTripCards(input,()=>saved,catalog);
  });
  await page.exposeFunction('fixtureAnswer',async input=>{
    const rows=calls.length?next:first;
    calls.push(input.requestId);
    const header='[[qd:places]]\n',fence=String.fromCharCode(96).repeat(3);
    const payload={area:'日本',picks:rows.map(([name,region,kind,local])=>[name,'沿途散步',region,kind,local,'留时间慢慢看'])};
    const answer=header+'先看这些地方，喜欢的可以收藏。\n'+fence+'quandeck-travel\n'+JSON.stringify(payload)+'\n'+fence;
    return composeStudio(input,{connection:{tool:'codex',connectionId:'fixture'},trip:true,current:()=>true,
      signal:new AbortController().signal,discovery:{question:input.question,area:'日本',catalog},
      recommendationCatalog:createRecommendationCatalog(()=>catalog),assist:async(req,report)=>{
        report({text:header});
        return {requestId:req.requestId,projectId:req.projectId,tool:'codex',connectionId:'fixture',
          contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'fixture',output:{answer}};
      }});
  });
  await page.addInitScript(key=>{
    let data;
    window.quandeckDesktop={
      bootstrap:async()=>{data=(await import('/src/data/repository.ts')).localDataSource;return {}},
      getConnection:async()=>({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:()=>()=>{},onNavigate:()=>()=>{},onSnapshot:fn=>data.subscribe(fn),command:(name,args)=>data[name](...args),
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
      onNoteAnswerProgress:()=>()=>{},composeStudio:input=>window.fixtureAnswer(input),
      travelPicture:async url=>{
        if(window.loadPublicPhoto)return window.loadPublicPhoto(url);
        if(window.slow){
          window.slow.url??=url;
          if(window.slow.url===url){
            window.slow.reads++;
            await new Promise(resolve=>{window.releaseThumbnail=resolve});
          }
        }
        const canvas=document.createElement('canvas');
        canvas.width=480;canvas.height=340;
        const ctx=canvas.getContext('2d');ctx.fillStyle='#abcade';ctx.fillRect(0,0,480,340);
        return canvas.toDataURL();
      },
      travelPlaces:async input=>{
        if(input.kind!=='receipt')return {rows:[]};
        const {missingTripCards}=await import('/src/data/tripPlaceScope.ts');
        const note=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===input.noteId);
        const saved=missingTripCards(note.studio,note.id,input.requestId);
        return saved?window.lookupSaved(input,saved):{rows:[]};
      }
    };
  },key);
  const nav=page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true});
  const grid=page.locator('#qds-article .qds-ideas [data-idea-key]');
  const conversation=page.locator('.qds-thread .qds-suggestion');
  const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const saved=i=>page.waitForFunction(([k,i])=>JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns[i]?.result,[key,i]);
  const decoded=async slot=>{
    await slot.scrollIntoViewIfNeeded();
    // The local landmark can render before the recovered catalogue photo.
    // Only the decoded catalogue source proves the public lookup succeeded.
    const img=slot.locator('img[data-ready][src^="data:image/"]').first();
    await img.waitFor();
    assert(await img.evaluate(async i=>{
      await i.decode();
      const bounds=i.getBoundingClientRect();
      return i.complete&&i.naturalWidth>=200&&i.naturalHeight>=120&&bounds.width>0&&bounds.height>0&&
        i.currentSrc.startsWith('data:image/')&&i.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    }));
  };
  const visible=async rows=>{
    for(const [name] of rows)await decoded(grid.filter({has:page.getByText(name,{exact:true})}).first());
    await decoded(conversation.filter({hasText:first[0][0]}).first());
    await grid.first().scrollIntoViewIfNeeded();
  };
  await openWorkspace(page,origin);
  await nav.click();
  if(!live)await page.evaluate(()=>{window.slow={reads:0}});
  await page.getByLabel('写下想法',{exact:true}).fill(seed);
  await page.getByRole('button',{name:'一起梳理',exact:true}).click();
  await saved(0);
  const early=(await note()).studio.turns[0].result;
  if(!live)assert.equal(early.catalog.lookup,'timeout');
  assert.equal(early.catalog.reused+(early.catalog.pendingStops?.length??0),first.length);
  await visible(first);
  assert.deepEqual((await note()).studio.turns[0].result,early);
  assert.deepEqual(reads,early.catalog.pendingStops?[calls[0]]:[]);
  assert.equal(await page.getByText(/云端地点查询超时/).count(),0);
  reads.length=0;
  if(!live){
    const slow=await page.evaluate(()=>window.slow);
    assert.equal(slow.reads,1);
    assert.deepEqual([...new Set(fallbacks)],[slow.url]);
  }
  const prompt=page.getByLabel('继续梳理',{exact:true});
  await prompt.fill('那岐阜还有哪些地方适合散步？');
  await prompt.press('Enter');
  await saved(1);
  if(live)await visible([...first,...next]);
  if(reads.length)assert.deepEqual(reads,[calls[1]]);
  reads.length=0;
  const original=await page.evaluate(k=>{
    const lib=JSON.parse(localStorage.getItem(k));
    for(const turn of lib.notes[0].studio.turns){
      const r=turn.result;
      r.catalog={lookup:'empty',reused:0,saved:0};
      delete r.ground;r.shape.sources=[];
      for(const row of r.shape.places)row[5]='';
      for(const p of r.shape.profiles){
        p.photos=[];p.sources='';p.address='';delete p.catalogAt;delete p.mapMarker;delete p.photoLinks;
      }
    }
    localStorage.setItem(k,JSON.stringify(lib));
    return lib.notes[0].studio;
  },key);
  await openWorkspace(page);
  await nav.waitFor();
  if(!await grid.first().isVisible()){
    await nav.click();
    if(!await grid.first().isVisible()){
      const entry=page.locator('button.qdir-open:visible').filter({has:page.getByText(seed,{exact:true})});
      await entry.first().click();
    }
  }
  await grid.first().waitFor();
  await visible([...first,...next]);
  await decoded(conversation.filter({hasText:next[0][0]}).first());
  assert.deepEqual(reads,[calls[1],calls[0]]);
  assert.equal(calls.length,2);
  assert.deepEqual((await note()).studio,original);
  assert.deepEqual(errors,[]);
  console.log('PASS two saved turns, both surfaces, independent exact reads, no note changes');
});
