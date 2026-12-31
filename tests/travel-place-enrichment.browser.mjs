// Native and UI paths share a synthetic unillustrated OSM feature. A delayed
// provider must not hold up the reply, mutate the heart, or replay on reopen.
import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {createPhotoDelivery} from '../desktop/app/travel-place-photos.mjs';
import {osmCredit} from '../desktop/app/travel-open-places.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const photo={url:'https://upload.wikimedia.org/wikipedia/commons/thumb/0/00/Sannei.jpg/960px-Sannei.jpg',
  caption:'三年坂',credit:'Synthetic Photographer',page:'https://commons.wikimedia.org/wiki/File:Sannei.jpg',
  license:'https://creativecommons.org/licenses/by-sa/4.0/',lic:'CC BY-SA 4.0'};
const scene={page:'https://www.mapillary.com/app/?pKey=100001',caption:'周边街景',credit:'Example · Mapillary',
  license:photo.license,lic:photo.lic};

await withBrowser(async create=>{
  for(const offline of [false,true]){
    const page=await create({viewport:{width:1440,height:930},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
    const failures=[],gate=Promise.withResolvers(),lifetime=new AbortController(),sender={};
    const names=[];
    let fills=0,searches=0,cloud=0;
    const delivery=createPhotoDelivery(async rows=>{
      fills++;
      await gate.promise;
      Object.assign(rows[0],{photo,scene});
    });
    const question='推荐京都的三宁坂'+(offline?'，禁止联网':'');
    page.setDefaultTimeout(8000);
    try{
      await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      page.on('pageerror',error=>failures.push(error.message));
      await page.exposeFunction('collectPhotos',async input=>({rows:[],additions:await delivery.take(sender,input)}));
      await page.exposeFunction('fixtureLookup',async(input,scope)=>{
        searches++;
        assert.equal(scope?.question,question);
        let sent=Promise.resolve();
        const frame='[[qd:places.v1|京都|named]]\n';
        const result=await composeStudio(input,{
          connection:{tool:'codex',connectionId:'test'},current:()=>true,trip:true,signal:lifetime.signal,
          discovery:{...scope,catalog:{search:async()=>{cloud++;return {items:[]}}}},
          placeProviders:{photos:delivery.begin(sender,input,lifetime.signal,()=>true),googleEnabled:()=>false,
            open:{find:async({name})=>{
              names.push(name);
              return {status:'ok',city:'京都市',credit:osmCredit,license:'https://www.openstreetmap.org/copyright',
                timestamp:'2026-01-01T00:00:00Z',items:[{type:'way',id:21,lat:34.9964,lon:135.7809,
                  source:'https://www.openstreetmap.org/way/21',tags:{name:'産寧坂',alt_name:'三年坂'}}]};
            }}},
          progress:studio=>{
            const e=structuredClone({noteId:input.noteId,requestId:input.requestId,stage:'responding',studio});
            sent=sent.then(()=>page.evaluate(e=>window.reportTrip?.(e),e));
          },
          assist:async(req,emit)=>{
            emit({text:frame});
            return {projectId:req.projectId,requestId:req.requestId,connectionId:'test',tool:'codex',
              contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer:frame}};
          }
        });
        await sent;
        return result;
      });
      await openWorkspace(page,origin);
      const button=name=>page.getByRole('button',{name,exact:true}).first();
      const tab=name=>page.getByRole('tab',{name,exact:true});
      const note=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes[0],key);
      const attach=()=>page.evaluate(async key=>{
        const {admitDiscovery}=await import('/src/data/tripDiscovery.ts');
        const {tripPlaceScope}=await import('/src/data/tripPlaceScope.ts');
        const canvas=document.createElement('canvas');
        const picture=canvas.toDataURL('image/jpeg');
        window.pictures=[];
        window.quandeckDesktop={
          readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(a,b)=>{
            if(localStorage.getItem(key)!==a)return false;
            localStorage.setItem(key,b);
            return true;
          },
          onNoteAnswerProgress:fn=>{window.reportTrip=fn;return ()=>{}},
          notePlaceGuide:async()=>({photos:[]}),
          travelPicture:async url=>{window.pictures.push(url);return picture},
          travelPlaces:req=>req.kind==='photos'?window.collectPhotos(req):Promise.resolve({rows:[]}),
          composeStudio:input=>{
            const n=input.discovery?admitDiscovery(input).note:JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===input.noteId);
            return window.fixtureLookup(input,tripPlaceScope(n.studio,n.studio.turns.at(-1)));
          }
        };
      },key);
      await attach();
      const field=page.getByLabel('写下想法',{exact:true});
      await field.fill(question);
      const t=performance.now();
      await field.press('Enter');
      const heart=page.locator('.qds-chat .qds-suggestion .qds-fave').first();
      await heart.click({trial:true});
      const elapsed=Math.round(performance.now()-t);
      await heart.click();
      await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k))?.notes[0]?.studio?.turns.at(-1)?.result,key);
      const saved=await note(),initial=saved.studio.turns.at(-1).result.shape;
      assert.deepEqual(names,['産寧坂']);
      assert.equal(saved.studio.favorites.length,1);
      assert.equal(initial.profiles[0].photos.length,0);
      assert.equal(fills,offline?0:1);
      assert.equal(cloud,offline?0:1);
      gate.resolve();
      if(!offline)await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns.at(-1).result.shape.profiles[0].streetScene,key);
      const enriched=await note(),shape=enriched.studio.turns.at(-1).result.shape;
      assert.deepEqual(enriched.studio.favorites,saved.studio.favorites);
      assert.deepEqual(shape.places,initial.places);
      assert.deepEqual(shape.profiles[0].photos,offline?[]:[photo]);
      assert.deepEqual(shape.profiles[0].streetScene,offline?undefined:scene);
      await tab('探索').click();
      await page.locator('.qds-explore .qds-tile').filter({hasText:shape.places[0][1]}).first().click();
      const summary=page.locator('summary').filter({hasText:'Mapillary'});
      assert.equal(await page.evaluate(url=>window.pictures.includes(url),scene.page),false);
      if(!offline){
        await summary.click();
        await page.getByRole('img',{name:scene.caption,exact:true}).waitFor();
        await page.waitForFunction(url=>window.pictures.includes(url),scene.page);
        await page.locator('a').filter({hasText:scene.credit}).waitFor();
      }else{
        assert.equal(await summary.count(),0);
        assert.deepEqual(await page.evaluate(()=>window.pictures),[]);
      }
      await openWorkspace(page);
      await button('帮你记').click();
      await button(saved.title).click();
      await tab('想法').click();
      await button('取消想去 · '+shape.places[0][1]).waitFor();
      assert.deepEqual((await note()).studio.turns.at(-1).result.shape.profiles[0].photos,offline?[]:[photo]);
      assert.equal(searches,1);
      assert.deepEqual(failures,[]);
      console.log({offline,elapsed,fills,cloud,selected:true,reopened:true});
    }catch(error){
      console.log({offline,names,searches,fills,cloud,failures,body:(await page.locator('body').innerText()).slice(-360)});
      throw error;
    }finally{gate.resolve();lifetime.abort();await page.context().close()}
  }
});
