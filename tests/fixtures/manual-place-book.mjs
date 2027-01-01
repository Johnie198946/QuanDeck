import assert from 'node:assert/strict';

const button=(root,name)=>root.getByRole('button',{name,exact:true});

async function chooseExport(page) {
  await button(page,'更多').first().click();
  await button(page.locator('.qds-options'),'导出笔记').click();
  const dialog=page.getByRole('dialog',{name:'导出笔记'});
  await dialog.waitFor();
  return dialog;
}

async function copy(page,dialog,format=/^网页手册/){
  const previous=await page.evaluate(()=>window.books.length);
  await dialog.getByRole('button',{name:format}).click();
  await dialog.waitFor({state:'hidden'});
  const copies=await page.evaluate(()=>window.books);
  assert.equal(copies.length,previous+1);
  return copies.at(-1);
}

// An attachment is private. Use only a generated, in-memory test image.
export async function verifyManualBook({page,tile,read}){
  const initial=await read();
  const plain=await copy(page,await chooseExport(page),/^正文 · Markdown/);
  assert.match(plain,/海湾公园/);
  assert.match(plain,/函馆/);
  assert.match(plain,/傍晚沿堤散步，拍夕阳。/);
  assert.doesNotMatch(plain,/示意图|海湾散步/);
  const dialog=await chooseExport(page);
  assert.equal(await dialog.getByRole('checkbox').count(),0);
  const art=await copy(page,dialog);
  assert.match(art,/class="place-print"/);
  assert.doesNotMatch(art,/海湾散步/);
  assert.deepEqual(await read(),initial);

  const image=await page.evaluate(()=>{
    const files=new Map();
    window.albumReads=0;
    Object.assign(window.quandeckDesktop,{
      saveAttachment:async(_,file)=>{
        const id=crypto.randomUUID();
        files.set(id,new Uint8Array(file.bytes));
        return {id,name:file.name,type:file.type,size:file.bytes.byteLength};
      },
      removeAttachment:async(_,id)=>{files.delete(id)},
      readKnowledgeImage:async(note,id)=>{
        if(note!=='guide-local'||!files.has(id))throw Error('foreign photo');
        window.albumReads++;
        return files.get(id);
      }
    });
    const cv=document.createElement('canvas');
    cv.width=920;cv.height=612;
    const ctx=cv.getContext('2d');
    ctx.fillStyle='#205743';ctx.fillRect(0,0,920,612);
    ctx.fillStyle='#f6a545';ctx.beginPath();ctx.arc(572,278,110,0,6.3);ctx.fill();
    ctx.fillStyle='#71b1bd';ctx.fillRect(0,337,920,275);
    return cv.toDataURL('image/png').split(',')[1];
  });
  await button(tile,'编辑卡片 · 海湾公园').click();
  const edit=page.getByRole('form',{name:'地点资料'});
  const file={name:'private-qa-sea.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')};
  await edit.locator('input[type=file]').setInputFiles(file);
  await edit.locator('img').first().waitFor();
  await button(edit,'保存补充').click();
  await tile.locator('img[data-ready]').first().waitFor();
  const saved=await read();
  const fileId=saved.userPlaces[0].capture.album.photos[0].fileId;
  // An updated srcdoc attribute is insufficient. The visible document can
  // still be the first draft if a fast image arrives during navigation.
  const reader=page.frameLocator('iframe[title="旅行手记阅读版"]');
  const preview=reader.locator('article[id^=site] figure img[src^="data:image/jpeg"]');
  for(let i=0;i<3;i++){
    if(i){
      await button(page,'查看行程').click();
      await page.locator('iframe[title="旅行手记阅读版"]').waitFor({state:'detached'});
    }
    await page.getByRole('tab',{name:'旅行手记',exact:true}).click();
    await preview.waitFor({state:'attached'});
    await preview.scrollIntoViewIfNeeded();
    assert(await preview.evaluate(async img=>{
      await img.decode();
      return img.naturalWidth===920&&img.naturalHeight===612&&img.getBoundingClientRect().width>0;
    }));
  }
  const reads=await page.evaluate(()=>window.albumReads);
  const openAlbum=async()=>{
    const box=await chooseExport(page);
    const option=box.getByRole('checkbox',{name:/我的地点封面/});
    assert.equal(await option.isChecked(),false);
    return {box,option};
  };
  const cancel=await openAlbum();
  await cancel.option.check();
  await page.keyboard.press('Escape');
  await cancel.box.waitFor({state:'hidden'});
  const normal=await copy(page,(await openAlbum()).box);
  assert.doesNotMatch(normal,/data:image\/jpeg|private-qa-sea|海湾散步/);
  assert(!normal.includes(fileId));
  assert.equal(await page.evaluate(()=>window.albumReads),reads);
  const request=await openAlbum();
  await request.option.check();
  const embedded=await copy(page,request.box);
  assert(!embedded.includes(fileId));
  assert.doesNotMatch(embedded,/private-qa-sea|海湾散步|attachment:|blob:/);
  assert(!embedded.includes(image));
  const decoded=await page.evaluate(async text=>{
    const doc=new DOMParser().parseFromString(text,'text/html');
    const pictures=doc.querySelectorAll('article[id^=site] figure img[src^="data:image/jpeg"]');
    if(pictures.length!==1)return null;
    const img=new Image();
    img.src=pictures[0].getAttribute('src');
    await img.decode();
    return [img.naturalWidth,img.naturalHeight];
  },embedded);
  assert.deepEqual(decoded,[920,612]);
  assert.match(embedded,/我的照片/);
  // Interrupt an already started attachment read. A late reply must
  // neither save this request nor enable the next one.
  const total=await page.evaluate(()=>{
    const host=window.quandeckDesktop,read=host.readKnowledgeImage;
    host.readKnowledgeImage=(...args)=>new Promise(resolve=>{
      window.releaseAlbum=()=>resolve(read(...args));
    });
    return window.books.length;
  });
  const stalled=await openAlbum();
  await stalled.option.check();
  await stalled.box.getByRole('button',{name:/^网页手册/}).click();
  await page.waitForFunction(()=>!!window.releaseAlbum);
  await button(stalled.box,'取消准备').click();
  assert.equal(await stalled.option.isChecked(),false,'cancel must clear consent');
  await page.evaluate(()=>{
    window.releaseAlbum();
    window.quandeckDesktop.readKnowledgeImage=async()=>{throw Error('file removed')};
  });
  await stalled.option.check();
  const unavailable=await copy(page,stalled.box);
  assert.equal(await page.evaluate(()=>window.books.length),total+1);
  assert.doesNotMatch(unavailable,/data:image\/jpeg|private-qa-sea|attachment:|blob:/);
  assert.match(unavailable,/class="place-print"/);
  assert.match(unavailable,/傍晚沿堤散步/);
  assert.deepEqual(await read(),saved);
}
