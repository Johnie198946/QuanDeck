import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:940,height:610},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  const results=await page.evaluate(async()=>{
    const {compareArtwork}=await import('/tests/fixtures/travel-icon-gallery.tsx');
    return compareArtwork();
  });
  assert.equal(results.count,30);
  assert.deepEqual(results.mismatches,[]);
  assert.deepEqual(results.materials,['train','bed','fork-knife','camera','star','flag','map-pin','map-pin','airplane']);
  assert.deepEqual(results.inline,['bus','coffee','shrine']);
  assert.deepEqual(results.exported.slice(0,2),['image/png',1280]);
  if(process.env.QUANDECK_UI_OUTPUT){
    const out=process.env.QUANDECK_UI_OUTPUT;
    await page.screenshot({path:out+'/travel-symbols.png',animations:'disabled'});
    const copy=page.locator('#sample-export');
    await copy.evaluate(el=>el.style.display='block');
    await copy.screenshot({path:out+'/map-export.png',animations:'disabled'});
  }
  console.log('PASS all 30 React and map symbols have identical geometry, inline places and offline map PNG.');
});
