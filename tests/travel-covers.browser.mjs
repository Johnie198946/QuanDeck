import assert from 'node:assert/strict';
import {readIdeas} from '../desktop/app/travel-ideas.mjs';
import {noteMapPage,noteMapRequest} from '../desktop/app/note-google-map.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
await withIsolatedPage({viewport:{width:1440,height:890},locale:'zh-CN',serviceWorkers:'block'},async page=>{
page.setDefaultTimeout(12000);
const key='quandeck.personal-knowledge.v1';
const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0],key);
const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'})};
const shape=readIdeas({area:'海湾',answer:'河畔的三间旅馆。',picks:[
  ['杉木酒店','看日落','海湾','酒店','The Cedar Hotel Portbury'],
  ['珍珠旅馆','先寄存行李','海湾','住宿','Pearl House'],
  ['晨光客栈','早上逛市集','海湾','客栈','Aurora Inn']]});
const labels=shape.places.map(row=>row[6]);
const errors=[],media=[],searches=[0,0,0];
const gate=Promise.withResolvers();
const pictures=Promise.withResolvers();
const rights={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET, POST'};
const photo=(route,size=540)=>route.fulfill({contentType:'image/svg+xml',
  body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="360"><rect width="540" height="360" fill="#bbd9cc"/></svg>'});
const tiles=page.locator('.qds-ideas .qds-tile');
const ready=(n,host)=>tiles.nth(n).locator('img[data-ready][src*="'+host+'"]').waitFor();
let quota=true;
try{
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  // Run the actual serialized frame, with synthetic single-use sessions and
  // local intercepted replies. Production only sends to the app origin.
  const html=noteMapPage('fixture').replaceAll("'quandeck://app'",JSON.stringify(origin));
  await page.route(origin+'/__guide',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.route(origin+'/session',async r=>{
    const i=Number(r.request().headers().authorization.split(' ')[1]);
    const input=await page.evaluate(i=>window.framesSeen[i],i);
    return r.fulfill({json:{key:'fixture',noteMap:noteMapRequest(input)}});
  });
  await page.route('https://places.googleapis.com/**',async r=>{
    const req=r.request();
    const reply=(json,status=200)=>r.fulfill({status,json,headers:rights});
    if(req.method()==='OPTIONS')return reply({});
    if(req.method()==='POST'){
      const n=labels.findIndex(label=>req.postDataJSON().textQuery.includes(label));
      if(n<0)return reply({},403);
      const count=++searches[n];
      await gate.promise;
      if(n===1&&count===1)return reply({},503);
      if(n===2&&quota)return reply({},429);
      const names=n===0?['bad','tiny','real']:['real'];
      return reply({places:[{displayName:{text:n===0?'The Cedar':labels[n]},primaryType:'hotel',
        addressComponents:[{longText:'Portbury',types:['locality']}],googleMapsUri:'https://maps.google.com/?q='+n,
        photos:names.map(name=>({name:'places/h'+n+'/photos/'+name,authorAttributions:[{displayName:'摄影者 '+n}]}))}]});
    }
    const [id,file]=req.url().match(/places\/(h\d)\/photos\/(\w+)\/media/).slice(1);
    media.push(id+'-'+file);
    return reply({photoUri:'https://lh3.googleusercontent.com/'+id+'-'+file});
  });
  await page.route('https://lh3.googleusercontent.com/**',r=>{
    const url=r.request().url();
    return url.endsWith('bad')?r.fulfill({body:'invalid bytes',contentType:'image/jpeg'}):photo(r,url.endsWith('tiny')?48:540);
  });
  await page.route('https://example.org/*.jpg',async r=>{
    await pictures.promise;
    if(r.request().url().endsWith('/expired.jpg'))return r.fulfill({status:404,body:''});
    return photo(r);
  });
  await page.goto(origin,{timeout:60000});
  const prompt=page.getByLabel('写下想法',{exact:true});
  await prompt.waitFor({timeout:45000});
  await page.evaluate(({key,shape})=>{
    let sink;
    window.framesSeen=[];window.repaired=[];window.inspect={blanks:0};
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
      onNoteAnswerProgress:cb=>{sink=cb;return ()=>{}},
      composeStudio:({requestId,noteId,revision,mode})=>new Promise(resolve=>{
        const result={requestId,noteId,revision,mode,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),stats:[{provider:'codex'}],shape};
        const report=studio=>sink({requestId,noteId,stage:'responding',studio:{provider:'codex',...studio}});
        window.begin=()=>{
          window.inspect.start=performance.now();
          report({stage:'checking',preview:result,text:shape.answer});
        };
        window.backup=()=>report({stage:'photos',covers:[{id:shape.places[0][0],displayed:true,photo:{
          url:'https://example.org/lead.jpg',page:'https://example.org/lead',caption:'杉木酒店',credit:'官网'}}]});
        window.finish=()=>resolve(result);
      }),
      googleNoteMapFrame:async input=>{
        if(!input.coverOnly)throw Error('未找到');
        const index=window.framesSeen.push(input)-1;
        window.inspect.firstMap??=performance.now();
        return location.origin+'/__guide#'+index;
      },
      loadIdeaAlbum:async input=>{
        if(!input.coverOnly)return {...input,photos:[]};
        if(Object.keys(input).sort().join(',')!=='coverOnly,noteId,placeId,requestId,turnId')throw Error('unexpected payload');
        window.repaired.push(input.placeId);
        return {...input,photos:[{url:'https://example.org/'+input.placeId+'.jpg',page:'https://example.org/'+input.placeId,
          credit:'酒店官网',caption:'客栈外景'}]};
      },
    };
    function inspect(){
      for(const card of document.querySelectorAll('.qds-visual[data-place-cover]')){
        if(!card.getBoundingClientRect().width)continue;
        window.inspect.firstCard??=performance.now();
        if(!card.querySelector('img[data-ready]')&&!card.querySelector('.qds-illustration')?.getBoundingClientRect().width)window.inspect.blanks++;
      }
      requestAnimationFrame(inspect);
    }
    inspect();
  },{key,shape});
  await prompt.fill('我想去海湾玩');await prompt.press('Enter');
  await page.waitForFunction(()=>!!window.begin);
  // This suite exercises legacy, unbound albums and map recovery. The
  // conversation suite separately verifies that new turns never start them.
  await page.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(lib=>{delete lib.notes[0].studio.turns[0].dialogue});
    window.begin();window.backup();
  });
  await tiles.nth(2).locator('.qds-illustration').waitFor();
  await page.waitForFunction(()=>window.framesSeen.length>=3);
  assert.equal(await tiles.locator('svg[data-scene="stay"]:visible').count(),3);
  assert.equal(await page.locator('.qds-progress .qds-suggestion .qds-illustration:visible').count(),3);
  await tiles.first().locator('.qd-image-loading[data-corner]').waitFor();
  await shot('hotel-first');
  pictures.resolve();
  await ready(0,'lead.jpg');
  // Maps is still blocked. The other cards must not wait for its timeout.
  await ready(1,'example.org');await ready(2,'example.org');
  assert.equal(await page.evaluate(()=>window.framesSeen.length),3);
  assert.equal(await tiles.locator('.qd-image-loading').count(),0,'a decoded cover wins while Maps is pending');
  gate.resolve();
  await ready(0,'h0-real');await ready(1,'h1-real');await ready(2,'example.org');
  assert.deepEqual(await page.evaluate(()=>window.repaired.slice().sort()),['p2','p3']);
  assert.deepEqual(media.filter(id=>id.startsWith('h0')),['h0-bad','h0-tiny','h0-real']);
  assert.deepEqual(searches,[1,2,1]);
  assert.equal(await tiles.nth(2).locator('.qds-illustration:visible').count(),0);
  assert.match(await tiles.nth(0).innerText(),/摄影者 0/);
  assert.equal((await read()).studio.turns[0].result,undefined);
  await shot('hotel-retry');
  quota=false;
  await page.context().setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
  await page.context().setOffline(false);await ready(2,'h2-real');
  await page.locator('.qds-progress .qds-photo-credit').nth(2).waitFor();
  assert.deepEqual(searches,[1,2,2]);
  await shot('hotel-found');
  const timings=await page.evaluate(()=>window.inspect);
  assert.equal(timings.blanks,0);
  assert.ok(timings.firstMap-timings.firstCard<1000);
  await page.evaluate(()=>window.finish());
  await page.locator('.qds-answer').waitFor();
  const before=await read();
  assert.deepEqual(before.studio.turns[0].result.shape.profiles.map(p=>p.photos.length),[0,1,1]);
  await page.evaluate(async()=>{
    window.quandeckDesktop.googleNoteMapFrame=async()=>{throw Error('未启用 Places API')};
    (await import('/ui/workbench/map/noteMapSession.ts')).invalidateNoteMaps();
  });
  await ready(0,'example.org');await ready(1,'example.org');await ready(2,'example.org');
  assert.deepEqual(await page.evaluate(()=>window.repaired.slice().sort()),['p1','p2','p3']);
  const after=await read();
  assert.equal(after.updatedAt,before.updatedAt);
  assert.deepEqual(after.studio.turns[0].result.shape.profiles.map(p=>p.photos.length),[1,1,1]);
  assert.doesNotMatch(JSON.stringify(after),/googleusercontent|摄影者|示意图|data:image|albumLoaded/);
  // A previously saved link can expire. No fetch while offline, no blank
  // frame, one retry of an empty browser result, no new model request.
  await page.evaluate(async()=>{window.mutateKnowledge=(await import('/src/data/knowledgeStore.ts')).mutateKnowledge});
  await page.context().setOffline(true);await page.waitForFunction(()=>!navigator.onLine);
  await page.evaluate(async()=>{
    window.retries=[];
    window.quandeckDesktop.loadIdeaAlbum=async input=>{
      window.retries.push(input.placeId);
      const photo={url:'https://example.org/renewed.jpg',page:'https://example.org/renewed',credit:'民宿',caption:'杉木酒店'};
      return {...input,photos:window.retries.length===1?[]:[photo]};
    };
    await window.mutateKnowledge(lib=>{lib.notes[0].studio.turns[0].result.shape.profiles[0].photos[0].url='https://example.org/expired.jpg'});
  });
  await tiles.first().locator('.qds-illustration:visible').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.retries),[]);
  await page.context().setOffline(false);
  await ready(0,'renewed.jpg');
  assert.deepEqual(await page.evaluate(()=>window.retries),['p1','p1']);
  assert.equal((await read()).updatedAt,before.updatedAt);
  // An already accepted itinerary may be the owner of the visible place.
  // Its live preview must not become a plan edit or change the photo count.
  await page.evaluate(async()=>{
    const {planFromResult,resultPlaces}=await import('/src/data/travelStudio.ts');
    window.previewRequests=[];
    const gate=Promise.withResolvers();
    window.showVisit=gate.resolve;
    window.quandeckDesktop.loadIdeaAlbum=async input=>{
      if(!input.coverOnly||input.turnId!=='confirmed')throw Error('unexpected album');
      window.previewRequests.push(input.placeId);
      await gate.promise;
      return {...input,previewOnly:true,photos:[{url:'https://example.org/market.jpg',page:'https://example.org/market',
        caption:'河畔夜市',credit:'夜市官网'}]};
    };
    await window.mutateKnowledge(lib=>{
      const note=lib.notes[0],s=note.studio,turn=s.turns[0];
      const r=structuredClone(turn.result);
      r.mode='plan';r.requestId='confirmed';
      const shape=r.shape;
      shape.places=[['v','河畔夜市','海湾','夜市','傍晚逛市场','s1','Pier Market',null,null,'','']];
      shape.profiles=[{...shape.profiles[0],id:'v',photos:[],sources:'s1'}];
      shape.sources=[['s1','河畔夜市','https://example.org/market']];
      shape.days=[{name:'海湾',base:'海湾',events:[['18:00','19:00','visit','逛河畔夜市','','Pier Market','傍晚逛市场','v','s1','plan','','']]}];
      shape.title='海湾行程';
      s.turns=[{...turn,id:r.requestId,mode:'plan',applied:true,result:r}];
      s.activePlanId=r.requestId;
      s.favorites=[resultPlaces(r)[0].key];
      note.projectTripPlan=planFromResult(r);
    });
  });
  await page.getByRole('tab',{name:'行程',exact:true}).first().click();
  const visit=page.locator('.qds-slot-info').filter({hasText:'逛河畔夜市'}).first();
  await visit.locator('.qds-illustration:visible').waitFor();
  await page.waitForFunction(()=>window.previewRequests.length>0);
  const adopted=await read();
  await page.evaluate(()=>window.showVisit());
  await visit.locator('img[data-ready][src$="market.jpg"]').waitFor();
  await page.locator('.qds-saved-detail img[data-ready][src$="market.jpg"]').first().waitFor();
  await shot('market-preview');
  await visit.click();
  const sheet=page.getByRole('dialog',{name:/河畔夜市/});
  await sheet.locator('img[data-ready][src$="market.jpg"]').first().waitFor();
  await sheet.getByRole('link',{name:'夜市官网',exact:true}).first().waitFor();
  assert.deepEqual(await page.evaluate(()=>window.previewRequests),['v']);
  assert.deepEqual((await read()).projectTripPlan,adopted.projectTripPlan);
  assert.deepEqual((await read()).studio.turns,adopted.studio.turns);
  assert.doesNotMatch(JSON.stringify(await read()),/market\.jpg|示意图/);
  assert.equal(await page.evaluate(()=>window.inspect.blanks),0);
  assert.deepEqual(errors,[]);
  console.log('Travel covers passed',JSON.stringify({firstCardMs:Math.round(timings.firstCard-timings.start),
    firstMapMs:Math.round(timings.firstMap-timings.start),blanks:timings.blanks,searches,media}));
}catch(error){
  console.error({errors,searches,media});await shot('hotel-issue');throw error;
}finally{gate.resolve();pictures.resolve();}
});
