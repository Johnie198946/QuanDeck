// The public Google page can supply an exact pin and a short-lived photo
// without a Place ID. Exercise the real picker, map card and gallery offline.
import {strict as assert} from 'node:assert';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installTravelRenderer} from './fixtures/travel-renderer.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const fixtures=['北山温泉','湖畔旅馆','北山温泉'].map((label,i)=>{
  const source='https://www.google.com/maps/place/test-'+i;
  return {term:['北山公园温泉','湖畔旅馆','东部温泉馆'][i],place:{label,kind:i===1?'hotel':'日间温泉',
    lat:35+i*.125,lon:135+i*.125,address:['北区','湖南区','东区'][i],url:source,
    ...i===1&&{placeId:'hotel-id'},thumbnail:{url:'https://lh3.googleusercontent.com/p/test-'+i,source,credit:'Google Maps'}}};
});
const shape=readTravelReceipt({answer:'看看这些地方。',area:'日本',places:[['p1','集合站','日本','火车站','上车','','集合站']]});

await withIsolatedPage({viewport:{width:1390,height:918},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(7500);
  const errors=[],requests=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const url=r.request().url();
    if(new URL(url).origin===origin)return r.continue();
    const index=fixtures.findIndex(x=>x.place.thumbnail.url===url);
    if(index<0)return r.abort();
    const file=['arashiyama','kyoto-station','kiyomizu'][index];
    return r.fulfill({path:'ui/workbench/map/landmarks/'+file+'.jpg',contentType:'image/jpeg'});
  });
  await page.exposeFunction('egoTrip',term=>{
    requests.push(term);
    return fixtures.filter(x=>x.term===term).map(x=>x.place);
  });
  await page.exposeFunction('pictureTrip',url=>{reads.push(url);return ''});
  await page.exposeFunction('searchTrip',()=>({rows:[]}));
  await installTravelRenderer(page,key,shape,{publicTiles:true});
  const button=(root,name)=>root.getByRole('button',{name,exact:true});
  const article=page.locator('#qds-article');
  const dialog=page.getByRole('dialog',{name:'旅行条件',exact:true});
  const where=dialog.locator('.qds-where');
  const atlas=article.locator('.qds-atlas');
  const card=atlas.locator('.qds-map-card');
  const image=async(root,i)=>{
    const img=root.locator('img[data-ready][src="'+fixtures[i].place.thumbnail.url+'"]').first();
    await img.waitFor();
    assert.ok(await img.evaluate(n=>n.naturalWidth>0));
  };
  await page.goto(origin,{timeout:60000});
  const start=page.getByLabel('写下想法',{exact:true});
  await start.fill('我想去日本');await start.press('Enter');
  await button(article,'想去 · 集合站').first().click();
  await button(page,'旅行工具').first().click();
  await page.getByText('调整旅行条件',{exact:true}).last().click();
  await dialog.locator('.qds-trip-row').filter({hasText:'目的地'}).click();
  await where.locator('.qds-where-name').first().click();
  for(const [i,{term}] of fixtures.entries()){
    if(i)await button(where,'添加地点').click();
    await where.getByRole('combobox',{name:'目的地',exact:true}).fill(term);
    const row=where.getByRole('option').filter({has:page.locator('[data-photo-provider=google]')}).first();
    await image(row,i);
    await row.click();
    await image(where.locator('ol li').nth(i),i);
  }
  await where.getByRole('switch',{name:'自驾旅行'}).click();
  await button(where,'预览路线').click();
  for(const i of fixtures.keys())await image(where.locator('.qdr-stage').nth(i),i);
  await button(where,'收起预览').click();
  await button(dialog,'保存条件').click();
  await dialog.waitFor({state:'hidden'});
  await page.getByRole('tab',{name:'地图',exact:true}).click();
  await button(atlas,'自驾路线').click();
  for(const [i,{place}] of fixtures.entries()){
    if(i)await button(card,'下一站').click();
    await image(card,i);
    await card.getByText('Google Maps',{exact:true}).first().waitFor();
    const link=card.getByRole('link',{name:'用 Google 地图导航到'+place.label});
    const url=new URL(await link.getAttribute('href'));
    assert.equal(url.searchParams.get('destination'),place.lat+','+place.lon);
  }
  await card.locator('.qds-card-link').click();
  await image(page.locator('.qds-gallery'),2);
  const note=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.studio?.kind==='travel'),key);
  assert.doesNotMatch(JSON.stringify(note),/googleusercontent|thumbnail|data:image/);
  assert.deepEqual(note.studio.trip.where.stops.map(p=>[p.label,p.lat,p.lon]),fixtures.map(({place:p})=>[p.label,p.lat,p.lon]));
  assert.deepEqual(requests,fixtures.map(f=>f.term));
  assert.deepEqual(reads,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS picker, route, three map cards and gallery with two same-name branches, no copied photos or extra lookups');
});
