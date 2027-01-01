import assert from 'node:assert/strict';
import { withBrowser } from './fixtures/isolated-chromium.mjs';
import { newLibraryNote } from './fixtures/workspace-ready.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321';
const baseline = process.env.QUANDECK_BASELINE === '1';
const sizes = [600000,500000,650000,230000];
async function openPage(newPage) {
  const page = await newPage({viewport:{width:1280,height:760}});
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.routeWebSocket(/.*/,()=>{});
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  return page;
}

async function checkSeparatePastes(page) {
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await newLibraryNote(page);
  const editor = page.getByRole('textbox',{name:'笔记正文'});
  const title='连续粘贴六幅插图';
  await page.getByRole('textbox',{name:'笔记标题'}).fill(title);
  const recordReads = () => {
    window.reads = [];
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function(key) {
      if (this.name === 'files' && String(key).startsWith('personal-knowledge:')) {
        window.reads.push({key,editor:!!document.querySelector('.qd-writer-content')});
      }
      return get.call(this,key);
    };
  };
  await page.evaluate(recordReads);
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'),{width:160,height:48});
    window.sample = await new Promise(resolve => canvas.toBlob(resolve));
  });
  for (let count=1; count<=6; count++) {
    await editor.evaluate((el,count) => {
      el.focus();
      const range = new Range();
      range.selectNodeContents(el);
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([window.sample],'插图-'+count+'.png',{type:'image/png'}));
      el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },count);
    await page.waitForFunction(count => {
      const images = [...document.querySelectorAll('.qd-writer-content img[data-note-image]')];
      return images.length === count &&
        images.every(img => img.naturalWidth === 160 && !img.dataset.noteImage.startsWith('pending-'));
    },count);
  }
  await page.waitForFunction(title=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')||'{}')
    .notes?.some(note=>note.title===title&&note.attachments.length===6),title);
  assert.equal(await page.evaluate(()=>window.reads.length),0,'fresh local previews should not need disk reads');
  await page.addInitScript(recordReads);
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await page.waitForFunction(()=>{
    const images = [...document.querySelectorAll('.qd-writer-content img[data-note-image]')];
    return images.length === 6 && images.every(img=>img.naturalWidth===160);
  });
  const reads=await page.evaluate(()=>window.reads);
  const body=reads.filter(read=>read.editor).map(read=>read.key);
  const covers=reads.filter(read=>!read.editor);
  assert.equal(new Set(body).size,6,'all six images must load from storage on reopen');
  assert.equal(body.length,6,'the editor should read each image only once');
  assert.ok(covers.length<=1&&covers.every(({key})=>body.includes(key)),'the directory may read one cover before opening the editor');
}

await withBrowser(async newPage => {
  const samples = [];
  for (let run=0; run<3; run++) {
    const page = await openPage(newPage);
    await page.evaluate(async sizes => {
      const at = new Date().toISOString();
      const files = sizes.map((size,index)=>({id:'img-'+index,type:'image/png',name:'diagram-'+index+'.png',size}));
      const lines = Array.from({length:85},(_,i)=>i % 2 ? '' : '第 '+String(i+1)+' 行。'+ '记录图像中的观察结果。'.repeat(5));
      for(const [index,line] of [2,46,80].entries()) lines[line]='![示意图](attachment:img-'+index+')';
      localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
        id:'long',title:'长笔记',body:lines.join('\n'),attachments:files,history:[],expansions:[],revision:22,createdAt:at,updatedAt:at
      }]}));
      const canvas = document.createElement('canvas'); canvas.width=1280; canvas.height=760;
      canvas.getContext('2d').fillRect(10,10,200,150);
      const png = new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve))).arrayBuffer());
      window.pictureReads = [];
      window.quandeckDesktop = {readKnowledge:async()=>localStorage.getItem('quandeck.personal-knowledge.v1'),
        readKnowledgeImage:async(_noteId,id)=>{
          const file = files.find(file=>file.id===id);
          window.pictureReads.push({id,bytes:file.size});
          const bytes = new Uint8Array(file.size); bytes.set(png);
          await new Promise(resolve=>setTimeout(resolve,12));
          return bytes;
        }};
    },sizes);
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    const article=page.getByRole('button',{name:'长笔记',exact:true});
    await article.waitFor();
    // Measure the article's cover and body separately from the directory thumbnail.
    await article.evaluate(button => button.addEventListener('click',()=>{
      window.pictureReads.length=0;
      const opened=performance.now();
      const observer=new MutationObserver(()=>{
        if (!document.querySelector('.qd-writer-content img')) return;
        observer.disconnect();
        requestAnimationFrame(()=>{window.notePaint=performance.now()-opened;});
      });
      observer.observe(document.body,{subtree:true,childList:true});
    },{capture:true,once:true}));
    await article.click();
    await page.waitForFunction(()=> document.querySelector('.qd-writer-content img')?.naturalWidth === 1280);
    await page.waitForFunction(()=>window.notePaint>0);
    const first = await page.evaluate(()=>({reads:window.pictureReads.slice(),paint:Math.round(window.notePaint)}));
    const frames = await page.evaluate(async()=>{
      const scroll = document.querySelector('.qd-writer-content').closest('.qr-reading-main');
      if (scroll.scrollHeight <= scroll.clientHeight) throw new Error('expected a scrollable article');
      const costs=[];
      let last=performance.now();
      for(let i=0;i<36;i++){
        await new Promise(requestAnimationFrame);
        const now=performance.now();costs.push(now-last);last=now;
        scroll.scrollTop=(scroll.scrollHeight-scroll.clientHeight)*i/35;
      }
      return costs.sort((a,b)=>a-b)[Math.floor(costs.length*.95)];
    });
    const bottom = page.locator('.qd-writer-content img').last();
    await bottom.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.qd-writer-content img')).at(-1)?.naturalWidth===1280);
    const total = await page.evaluate(()=>window.pictureReads);
    samples.push({firstPaintMs:first.paint,firstReads:first.reads.length,firstBytes:first.reads.reduce((sum,item)=>sum+item.bytes,0),scrollP95Ms:Math.round(frames),totalReads:total.length});
    if (!baseline) {
      assert(!first.reads.some(read=>read.id==='img-2'),'offscreen originals are deferred');
      assert.equal(total.filter(read=>read.id==='img-0').length,1,'cover and first image reuse one read');
    }
    await page.close();
  }
  console.log(JSON.stringify({mode:baseline?'baseline':'checked',samples}));
  if (!baseline) await checkSeparatePastes(await openPage(newPage));
});
