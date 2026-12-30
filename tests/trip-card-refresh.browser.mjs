// Synthetic receipts and a delayed Maps frame. The same note stays open
// while its chat thumbnail, idea card, detail sheet and editor repaint.
import assert from 'node:assert/strict';
import {readIdeas} from '../desktop/app/travel-ideas.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const storage='quandeck.personal-knowledge.v1';
const shape=readIdeas({area:'海湾',answer:'可以沿河住一晚。',picks:[
  ['北岸温泉旅馆','傍晚泡汤','海湾','温泉旅馆','North Bank Inn'],
  ['南岸温泉旅馆','早起散步','海湾','温泉旅馆','South Bank Inn'],
  ['松林客栈','在庭院喝茶','海湾','客栈','Pine Inn']]});
const output=process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:1512,height:875},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(9000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.route('https://lh3.googleusercontent.com/**',r=>r.request().url().endsWith('/bad')?
    r.fulfill({body:'broken',contentType:'image/jpeg'}):
    r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><rect width="800" height="480" fill="#528b90"/></svg>'}));
  let verified=false;
  await page.route('https://example.org/receipt.jpg',r=>verified?
    r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="760" height="380"><rect width="760" height="380" fill="#687c5b"/></svg>'}):
    r.fulfill({status:503,body:''}));
  await page.route(origin+'/__guide',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Local test frame</title>'}));
  await page.goto(origin,{timeout:60000});
  const prompt=page.getByLabel('写下想法',{exact:true});
  await prompt.waitFor({timeout:45000});
  await page.evaluate(({storage,shape})=>{
    window.calls={agent:0,maps:[],albums:0};
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(storage),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(storage)!==a)return false;localStorage.setItem(storage,b);return true},
      onNoteAnswerProgress:()=>()=>{},
      composeStudio:async({requestId,noteId,revision,mode})=>{
        window.calls.agent++;
        return {requestId,noteId,revision,mode,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),
          stats:[{provider:'codex'}],shape,coverOnly:true,raw:shape.answer};
      },
      googleNoteMapFrame:async input=>{
        window.calls.maps.push(input);
        return location.origin+'/__guide';
      },
      loadIdeaAlbum:async input=>{window.calls.albums++;return {...input,photos:[]}},
    };
  },{storage,shape});
  const sheet=page.locator('.qds-place-sheet');
  const cards=page.locator('.qds-ideas .qds-tile');
  const chat=page.locator('.qds-thread .qds-suggestion');
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],storage);
  const shot=async name=>{if(output)await page.screenshot({path:output+'/refresh-'+name+'.png',animations:'disabled'})};
  const open=async i=>{await cards.nth(i).locator('.qds-tile-open').click();await sheet.waitFor()};
  const close=async()=>{await sheet.getByRole('button',{name:'关闭详情'}).click();await sheet.waitFor({state:'detached'})};
  const retry=()=>sheet.getByRole('button',{name:'重试',exact:true}).click();
  const pending=async()=>{
    await page.waitForFunction(()=>[...document.querySelectorAll('iframe')].some(f=>f.contentDocument?.title==='Local test frame'));
    return page.frames().find(f=>f.url()===origin+'/__guide');
  };
  const deliver=async (label,ids)=>{
    const frame=await pending();
    assert(frame);
    await frame.evaluate(({label,ids})=>parent.postMessage({guide:{title:label,map:'https://maps.google.com/?q=test',summary:'合成说明',items:[],
      photos:ids.map(id=>({url:'https://lh3.googleusercontent.com/'+id,credit:'Google Maps',authors:[{name:'示例作者'}]}))}},location.origin),{label,ids});
  };
  const check=async (row,id)=>{
    const img=row.locator('img[data-ready][src$="/'+id+'"]');
    await img.waitFor();
    assert(await img.evaluate(i=>i.complete&&i.naturalWidth===800));
    assert.match(await row.innerText(),/Google Maps[\s\S]*示例作者/);
  };
  try{
    await prompt.fill('我想去海湾玩');await prompt.press('Enter');
    await chat.nth(2).waitFor();await cards.nth(2).waitFor();
    const before=await read();
    assert.equal(before.studio.turns[0].dialogue,true);
    assert.deepEqual(await page.evaluate(()=>window.calls),{agent:1,maps:[],albums:0});
    await open(0);await retry();
    await deliver('North Bank Inn',Array.from({length:8},(_,i)=>'north-'+i));
    await sheet.locator('[data-layer=current] img[data-ready]').waitFor();
    assert.match(await sheet.locator('.qds-stage').innerText(),/1\s*\/\s*8/);
    await shot('detail');
    await check(chat.first(),'north-0');await check(cards.first(),'north-0');
    await sheet.getByRole('button',{name:'下一张照片'}).click();
    await sheet.locator('[data-layer=current] img[src$="/north-1"]').waitFor();
    await close();
    await check(cards.first(),'north-0');
    assert.equal(await cards.nth(1).locator('img[data-ready]').count(),0);
    await shot('cards');
    // Reopening a live card or its schedule editor does not start another lookup.
    await open(0);
    await sheet.locator('[data-layer=current] img[src$="/north-0"]').waitFor();
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'detached'});
    await cards.first().locator('.qds-add').click();
    const editor=page.locator('.qds-plan-editor');
    await check(editor.locator('.qds-picked-stop'),'north-0');
    await editor.getByRole('button',{name:'返回',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.calls.maps.length),1);

    // The originating sheet can disappear while both cards still need its result.
    await open(1);await retry();await pending();await close();
    await deliver('South Bank Inn',['bad','south']);
    await check(cards.nth(1),'south');await check(chat.nth(1),'south');
    await check(chat.first(),'north-0');
    assert.deepEqual((await read()).studio,before.studio);

    // A later, exact public map match can wake an already mounted card.
    // Changing the branch before the photo arrives must retire the old frame.
    const match=async id=>page.evaluate(async id=>{
      const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
      await mutateKnowledge(lib=>{
        const profile=lib.notes[0].studio.turns[0].result.shape.profiles[2];
        profile.address='海湾 '+id;
        profile.mapMarker={placeId:id,lat:35,lon:134,url:'https://www.google.com/maps/search/?api=1&query='+id};
      });
    },id);
    await match('pineEast');
    const old=await pending();
    await match('pineWest');
    await page.waitForFunction(()=>window.calls.maps.at(-1).from.placeId==='pineWest');
    assert(old.isDetached());
    await deliver('Pine Inn',['west']);
    await check(cards.nth(2),'west');await check(chat.nth(2),'west');
    const calls=await page.evaluate(()=>window.calls);
    assert.equal(calls.agent,1);
    assert.equal(calls.albums,0);
    assert.deepEqual(calls.maps.map(q=>[q.from.label,!!q.coverOnly,q.from.placeId]),[
      ['North Bank Inn',false,undefined],['South Bank Inn',false,undefined],
      ['Pine Inn',true,'pineEast'],['Pine Inn',true,'pineWest']]);
    assert.doesNotMatch(JSON.stringify(await read()),/googleusercontent|示例作者/);
    await page.evaluate(async()=>{(await import('/ui/workbench/map/noteMapSession.ts')).invalidateNoteMaps()});
    await cards.first().locator('img[data-ready]').waitFor({state:'detached'});
    await chat.nth(1).locator('img[data-ready]').waitFor({state:'detached'});
    await deliver('Pine Inn',['west-renewed']);
    await check(chat.nth(2),'west-renewed');
    // An Agent preview fails before a verified photo with the same URL
    // arrives. Recover the open sheet as well as both existing cards.
    const receipt=async verified=>page.evaluate(async verified=>{
      const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
      await mutateKnowledge(lib=>{
        const profile=lib.notes[0].studio.turns[0].result.shape.profiles[0];
        const link={url:'https://example.org/receipt.jpg',page:'https://example.org/inn',caption:'北岸',credit:'旅馆'};
        if(verified)profile.photos=[link];
        else profile.photoLinks=[link];
      });
    },verified);
    await open(0);
    await receipt(false);
    await sheet.locator('.qds-empty-gallery').filter({hasText:'照片加载失败'}).waitFor();
    await cards.first().locator('img').waitFor({state:'detached'});
    await chat.first().locator('img').waitFor({state:'detached'});
    verified=true;
    await receipt(true);
    for(const slot of [sheet,cards.first(),chat.first()]){
      await slot.locator('img[data-ready][src$="/receipt.jpg"]').waitFor();
    }
    await close();
    assert.equal(await page.evaluate(()=>window.calls.agent),1);
    assert.deepEqual(errors,[]);
    console.log('PASS live album, close before reply, fallback, editor, branch replacement, invalidation, verified link and no Maps writes');
  }catch(error){await shot('failure');console.error(errors,await page.evaluate(()=>window.calls));throw error}
});
