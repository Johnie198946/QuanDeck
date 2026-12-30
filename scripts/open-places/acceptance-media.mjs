// Explicit live media check. No access to the regular browser profile,
// saved notes or Google. Fixture inputs only. Keep the set of remote
// images closed even if live catalogue data changes.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import covers from './covers.json' with {type:'json'};
import {writeFileSync} from 'node:fs';
import {withBrowser} from '../../tests/fixtures/isolated-chromium.mjs';
import {openWorkspace} from '../../tests/fixtures/workspace-ready.mjs';
import {openPlacePreview} from '../../desktop/app/travel-open-config.mjs';
import {loadReferencePicture} from '../../desktop/app/card-pictures.mjs';
const folder=process.env.QUANDECK_UI_OUTPUT;
const urls=new Set([
  ...Object.values(covers).map(r=>r.photo.url),
  'https://www.tofuokutan.info/okutankanban021.jpg',
  'https://tousuiro.com/wp-content/themes/tousuiro-com/images/gion/gion__photo.jpg',
  'https://www2.myjcom.jp/special/jch/fukuaji/shop/upimage/kansai17_okaru_main.jpg',
  'https://yamamotomenzou.com/img/slide/slide_01.jpg',
  'https://www.kyoto-nishiki.or.jp/wp-content/uploads/2020/12/store-56-0.jpg'
]);
const allowed=url=>urls.has(url)||/^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[0-9a-f]{64}\.(webp|jpg|png)$/.test(url);
const viaHost=url=>/^(?:thumb|upload)\.wikimedia\.org$|^www2\.myjcom\.jp$/.test(new URL(url).hostname);
const key='quandeck.personal-knowledge.v1';
const scenarios=(primary,frame)=>[
  {test:'normal',text:primary,command:frame,expect:[25,18],query:'mixed'},
  {test:'night',text:'推荐京都的夜生活、购物、娱乐和公园，只查 OpenStreetMap',command:'[[qd:places.v2|京都|nightlife+shopping+entertainment+park]]\n',expect:[12],query:'open-categories'},
  {test:'osaka',text:'大阪有哪些购物中心？',command:'[[qd:places.v1|大阪|mall]]\n',expect:[3],query:'open-osaka'},
  {test:'malls',text:'京都有哪些购物中心？',command:'[[qd:places.v1|京都|mall]]\n',expect:[3],query:'open-malls'},
  {test:'parks',text:'推荐大阪的游乐园',command:'[[qd:places.v1|大阪|amusement]]\n',expect:[3],query:'open-osaka-parks'},
  {test:'tokyo-parks',text:'东京有什么主题公园？',command:'[[qd:places.v1|东京|amusement]]\n',expect:[3],query:'open-tokyo-parks'},
  {test:'department',text:'东京有哪些百货商店',command:'[[qd:places.v1|东京|department]]\n',expect:[3],query:'open-tokyo-department'},
  {test:'coffee',text:'大阪有什么咖啡店？',command:'[[qd:places.v1|大阪|cafe]]\n',expect:[3],query:'open-osaka-coffee'},
  {test:'cafe',text:'京都有哪些咖啡馆',command:'[[qd:places.v1|京都|cafe]]\n',expect:[3],query:'open-cafe'},
  {test:'gifts',text:'推荐京都的礼品店',command:'[[qd:places.v1|京都|gift]]\n',expect:[3],query:'open-gifts'},
  {test:'bars',text:'京都有哪些酒吧？',command:'[[qd:places.v1|京都|bar]]\n',expect:[3],query:'open-bars'},
  {test:'local',text:'推荐京都的景点，禁止联网',command:'[[qd:places.v1|京都|all]]\n',expect:[4,4],query:'open-first'},
];
async function inspect(page,test,round,expected){
  await page.getByRole('tab',{name:'探索',exact:true}).click();
  const root=page.locator('.qds-explore');
  const cards=root.locator('.qds-tile'),more=root.getByRole('button',{name:/^再看 /});
  await cards.first().waitFor();
  for(let i=0;i<10&&await more.count();i++)await more.click();
  const count=await cards.count();
  console.log('grid',test,round,count);
  const output=[];
  for(let i=0;i<count;i++){
    const card=cards.nth(i);
    await card.scrollIntoViewIfNeeded();
    const name=(await card.locator('.qds-tile-open strong').first().innerText()).trim();
    const ok=await card.evaluate(async e=>{
     const until=performance.now()+11200;
     while(performance.now()<until){
       const img=e.querySelector('img');
       if(img?.dataset.ready==='true'&&img.complete&&getComputedStyle(img).opacity==='1'&&img.getBoundingClientRect().width>20){
        await img.decode();return {w:img.naturalWidth,h:img.naturalHeight,host:img.src.startsWith('data:image')?'native':new URL(img.src).hostname};
       }
       await new Promise(resolve=>setTimeout(resolve,90));
     }
    });
    output.push({name,...ok,credit:await card.locator('.qds-map-credit').count()});
    if(folder&&(i%6===4||i===count-1))await page.screenshot({path:folder+'/'+test+'-'+round+'-'+i+'.png',animations:'disabled'});
  }
  if(folder)writeFileSync(folder+'/'+test+'-'+round+'.json',JSON.stringify(output,null,2));
  const missing=output.filter(p=>!(p.w>=200&&p.h>=120));
  console.log(JSON.stringify({test,round,count,expected,missing,credited:output.filter(p=>p.credit).length,local:output.filter(p=>p.host==='native').length}));
  assert.equal(count,expected);
  assert.equal(new Set(output.map(r=>r.name)).size,output.length);
  assert.equal(missing.length,0);
  if(test==='osaka')assert.deepEqual(output.map(r=>r.name),['阪急三番街 南館','NU茶屋町','アジア太平洋トレードセンター']);
  assert.equal(output.filter(p=>p.credit).length,test==='normal'?10:expected);
  if(test==='parks')assert(output.some(r=>r.name==='日本环球影城'));
  if(test==='tokyo-parks')assert(!output.some(r=>/NHK/i.test(r.name)));
  if(test!=='normal'){
    const licensed=['local','malls','osaka','department'].includes(test);
    if(licensed)assert(output.every(r=>r.host==='native'&&r.credit));
    // A visible tile must lead to the same photo with the photographer
    // and licence, including after More and under an offline restriction.
    const photos=await page.evaluate(([key,round])=>{
      const {shape}=JSON.parse(localStorage.getItem(key)).notes[0].studio.turns[round].result;
      return shape.profiles.map(p=>p.photos[0]);
    },[key,round]);
    for(const [i,photo] of photos.entries()){
      assert(photo.credit&&photo.page);
      if(licensed)assert(photo.license&&photo.lic);
      await cards.nth(i).locator('.qds-tile-open').click();
      const detail=page.locator('dialog.qds-place-sheet[open]');
      await detail.locator('.qds-gallery img[data-ready]').first().waitFor();
      const links=await detail.locator('.qds-gallery figcaption a').evaluateAll(list=>
        list.map(a=>({href:a.href,text:a.innerText.trim()})));
      assert(links.some(a=>a.href===new URL(photo.page).href&&a.text.includes(photo.credit)),output[i].name);
      if(photo.license)assert(links.some(a=>a.href===new URL(photo.license).href&&a.text.includes(photo.lic)),output[i].name);
      if(folder&&!i&&!round)await page.screenshot({path:folder+'/'+test+'-detail.png',animations:'disabled'});
      await page.keyboard.press('Escape');
      await detail.waitFor({state:'hidden'});
    }
    console.log('detail credits',test,round,photos.length);
  }
  return output;
}
export async function checkMedia(exercise,primary,frame){
 const origin=process.env.QUANDECK_UI_URL;
 assert.match(origin||'',/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(process.platform,'darwin');
 await withBrowser(async create=>{
   for(const {test,text,command,expect,query} of scenarios(primary,frame)){
    const page=await create({viewport:{width:1440,height:930},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
    const offline=test==='local',gate=Promise.withResolvers();
    gate.promise.catch(()=>{});
    const errors=[],external=[],native=[],deny=[];
    const button=name=>page.getByRole('button',{name,exact:true}).first();
    const tab=name=>page.getByRole('tab',{name,exact:true});
    let count=0;
    page.setDefaultTimeout(9700);
    try{
      await page.route('**/*',r=>{
        const url=r.request().url();
        if(new URL(url).origin===origin)return r.continue();
        external.push(new URL(url).hostname);
        if(!offline&&allowed(url)&&!viaHost(url))return r.continue();
        if(!allowed(url))deny.push(new URL(url).hostname);
        return r.abort();
      });
      page.on('pageerror',e=>errors.push(e.message));
      await page.exposeFunction('pictureFixture',async(url,mode)=>{
        if(!allowed(url))return '';
        native.push({host:new URL(url).hostname,mode});
        if(mode==='local')return await openPlacePreview(url)||'';
        if(offline){errors.push('network fallback after veto');return ''}
        return loadReferencePicture(url,AbortSignal.timeout(13800)).catch(()=>'');
      });
      await page.exposeFunction('fixtureLookup',async(input,discovery)=>{
        try{
          const seen=input.expandIdeas?.seen;
          assert.equal(++count,seen?2:1);
          let sent=Promise.resolve();
          const progress=studio=>{
            const event=structuredClone({requestId:input.requestId,noteId:input.noteId,stage:'responding',studio});
            sent=sent.then(()=>page.evaluate(e=>window.reportTrip?.(e),event));
          };
          const result=await exercise(seen?(offline?'open-more':'mixed-more'):query,text,command,'请从下方选择感兴趣的地点。',seen,
            {input,discovery,action:delay(530),progress});
          await sent;
          return result;
        }catch(e){gate.reject(e);throw e}
      });
      await openWorkspace(page,origin);
      if(offline)await button('帮你记').click();
      await page.evaluate(async key=>{
        const {admitDiscovery}=await import('/src/data/tripDiscovery.ts');
        const {tripPlaceScope}=await import('/src/data/tripPlaceScope.ts');
        window.quandeckDesktop={
          readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
          onNoteAnswerProgress:fn=>{window.reportTrip=fn;return ()=>{}},
          notePlaceGuide:async()=>{if(window.blockMedia)throw Error('No web guides');return {photos:[]}},
          travelPicture:window.pictureFixture,composeStudio:input=>{
            const note=input.discovery?admitDiscovery(input).note:JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===input.noteId);
            return window.fixtureLookup(input,tripPlaceScope(note.studio,note.studio.turns.at(-1)));
          }
        };
      },key);
      if(offline)await page.evaluate(()=>window.blockMedia=true);
      const field=page.getByLabel('写下想法',{exact:true});await field.fill(text);await field.press('Enter');
      const names=new Set();
      for(const [i,expected] of expect.entries()){
        if(i){
          await tab('想法').click();
          await page.locator('.qds-ideas .qds-more-ideas').first().click();
        }
        await Promise.race([gate.promise,page.waitForFunction(([key,index])=>!!JSON.parse(localStorage.getItem(key))?.notes?.[0]?.studio?.turns[index]?.result,[key,i])]);
        const list=await inspect(page,test,i,expected);
        for(const item of list){assert(!names.has(item.name));names.add(item.name)}
      }
      console.log('CHECK',test,names.size,'native',native.length,'external',external.length,'denied',deny,'errors',errors);
      assert.equal(count,expect.length);
      assert.deepEqual(errors,[]);
      assert.deepEqual(deny,[]);
      if(offline){assert.equal(external.length,0);assert(native.length>0&&native.every(r=>r.mode==='local'))}
    }catch(e){
      process.exitCode=1;console.error('FAIL',test,errors,e.message,e.stack?.slice(0,290));
      if(folder)await page.screenshot({path:folder+'/'+test+'-fail.png',animations:'disabled'}).catch(()=>{});
      if(/429|403|401/.test(e.message))break;
    }finally{await page.context().close()}
   }
 });
}
