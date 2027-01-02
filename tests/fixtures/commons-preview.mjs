import assert from 'node:assert/strict';

export async function checkLatePreview({page,root,read},{commons,card,button,waitPaint,delivery}){
  const before=await read();
  // The local copy can arrive after the publisher starts loading. Drive
  // both completion orders with responses intercepted in the isolated page.
  let started;
  const pending=new Promise(resolve=>{started=resolve});
  await page.route(commons,route=>{started(route)});
  await page.evaluate(url=>{
    const canvas=document.createElement('canvas');
    canvas.width=810;canvas.height=540;
    const data=canvas.toDataURL('image/jpeg');
    window.quandeckDesktop.travelPicture=async(ref,size)=>{
      if(ref!==url||size===true){window.forbidden.push('图片');return ''}
      if(size==='local')await new Promise(resolve=>{window.provideLocal=resolve});
      return data;
    };
  },commons);
  await button(root,'搜索地点库').click();
  const box=root.getByRole('searchbox',{name:'在地点库搜索'});
  await box.fill('京都购物中心');
  await box.press('Enter');
  const tile=card(root,'河畔商场');
  const ready='img[data-ready][src^="data:image/jpeg"]';
  await tile.locator(ready).first().waitFor();
  await tile.locator('.qds-tile-open').click();
  const sheet=page.locator('.qds-place-sheet[open]');
  await sheet.waitFor();
  await page.waitForFunction(()=>typeof window.provideLocal==='function');
  const remote=await Promise.race([pending,page.waitForTimeout(5000).then(()=>null)]);
  assert(remote,'expected a pending publisher request');
  const displayed=sheet.locator('[data-layer=current]');
  if(delivery==='failure'){
    await remote.abort();
    await waitPaint(page);
  }else if(delivery==='fast'){
    await remote.fulfill({contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="760" height="400"><rect width="760" height="400" fill="#527b69"/></svg>'});
    await displayed.locator('img[data-ready][src="'+commons+'"]').waitFor();
  }
  try{
    await page.evaluate(()=>window.provideLocal());
    await waitPaint(page);
    const image=displayed.locator(delivery==='fast'?'img[data-ready][src="'+commons+'"]':ready);
    await image.waitFor({timeout:4500});
    assert.equal(await image.evaluate(img=>img.naturalWidth),delivery==='fast'?760:810);
    assert.match(await sheet.locator('figcaption').innerText(),/照片示例/);
  }finally{
    if(delivery==='pending')await remote.abort().catch(()=>{});
  }
  await waitPaint(page);
  await displayed.locator('img[data-ready]').waitFor({timeout:3000});
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
  assert.deepEqual((await read()).userPlaces,before.userPlaces);
}
