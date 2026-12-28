// Exercise the actual library -> work note transition with synthetic data only.
// Count layout-dependent reads rather than setting a machine-specific time limit.
import assert from 'node:assert/strict';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const title='年度培训计划与会议照片摘录';
const original='开场环节有三位讲师。';

function fixture(){
  const at=new Date().toISOString(),id=randomUUID(),requestId=randomUUID();
  const attachments=Array.from({length:12},(_,i)=>({
    id:randomUUID(),type:'image/heic',name:'课件-'+(i+1)+'.heic',size:(i%3?1350:4900)*1024,
  }));
  const photoPages=attachments.map((f,i)=>({
    fileId:f.id,number:i+1,method:'vision',text:'第 '+(i+1)+' 页。'+'按月核对课程和场地。'.repeat(110),
  }));
  const answer=['# 年度培训计划',original,...Array.from({length:10},(_,i)=>[
    '## 第 '+(i+1)+' 组',
    '### 材料与人员',
    '需要提前**确认报名人数**，核对资料。〔图 '+(i+1)+'〕',
    '| 环节 | 内容 |\n|---|---|\n| 开场 | 介绍流程 |\n| 体验 | 现场演示 |',
    ...Array.from({length:5},(_,j)=>'事项 '+(i+1)+'-'+(j+1)+'。'+'记录每个环节的时间和注意事项。'.repeat(6)),
  ].join('\n\n'))].join('\n\n');
  const body=[answer,'## 原始说明与照片',title,...photoPages.flatMap((p,i)=>[
    '图 '+p.number+'　'+p.text,'!['+attachments[i].name+'](attachment:'+p.fileId+')',
  ])].join('\n\n');
  const turn={id:requestId,mode:'note',at,question:title,applied:true,
    media:{photoBrief:'notes',imageIds:attachments.map(f=>f.id)},
    result:{mode:'note',requestId,noteId:id,revision:1,sourceIds:[id+'@1'],at,raw:answer,stats:[],
      shape:readTravelReceipt({answer}),photoPages}};
  return {id,title,body,revision:2,attachments,history:[],expansions:[],createdAt:at,updatedAt:at,
    studio:{kind:'note',seed:title,turns:[turn],favorites:[],clips:[],work:{refs:[]}}};
}

async function run(browser){
  const context=await browser.newContext({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion:'reduce'});
  try{
    const page=await context.newPage(),errors=[],note=fixture();
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.addInitScript(({note,key})=>{
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
    },{note,key});
    await page.goto(origin);
    await page.locator('.qds-start.compact').waitFor();
    await page.evaluate(key=>{
      const jpeg=width=>{
        const canvas=document.createElement('canvas');
        canvas.width=width;canvas.height=width/2;
        return Uint8Array.from(atob(canvas.toDataURL('image/jpeg').split(',')[1]),c=>c.charCodeAt(0));
      };
      const small=jpeg(80),large=jpeg(720);
      window.reads=[];window.running=0;window.peak=0;window.measured=0;window.writes=0;
      const desc=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'innerText');
      Object.defineProperty(HTMLElement.prototype,'innerText',{...desc,get(){
        if(this.matches('.qd-writing .editable'))window.measured++;
        return desc.get.call(this);
      }});
      window.quandeckDesktop={
        platform:'darwin',readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,next)=>{
          if(localStorage.getItem(key)!==before)return false;
          window.writes++;localStorage.setItem(key,next);return true;
        },
        readKnowledgePicturePreview:async(noteId,id,enlarged)=>{
          window.reads.push({noteId,id,enlarged});
          window.peak=Math.max(window.peak,++window.running);
          try{
            await window.hold;
            await new Promise(resolve=>setTimeout(resolve,25));
            return enlarged?large:small;
          }finally{window.running--}
        },
        copyKnowledgeImage:async png=>{window.copied=new DataView(png).getUint32(16)},
      };
      document.addEventListener('click',e=>{
        if(!e.target.closest('[data-library-id]'))return;
        window.measured=0;window.reads=[];window.start=performance.now();window.painted=0;
        const tick=()=>{
          if(!document.querySelector('.bodyContent'))return requestAnimationFrame(tick);
          requestAnimationFrame(()=>{window.painted=Math.round(performance.now()-window.start)});
        };
        requestAnimationFrame(tick);
      },true);
    },key);
    const button=name=>page.getByRole('button',{name,exact:true});
    const entry=button(title);
    const body=page.locator('.bodyContent');
    const paragraph=body.locator('p.editable').first();
    const back=page.locator('.qd-writing .crumb');
    const grid=page.locator('.chatHistory .qn-message-media');
    const scrollToGrid=()=>page.locator('.chatHistory').evaluate(el=>{el.scrollTop=0});
    const saved=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const samples=[];
    async function open(keyboard=false){
      await entry.waitFor();
      await page.waitForFunction(()=>!window.running);
      if(keyboard)await entry.press('Enter');else await entry.click();
      await page.waitForFunction(()=>window.painted>0&&!!document.querySelector('.bodyContent'));
      const actual=await page.evaluate(()=>({ms:window.painted,reads:window.measured,previews:window.reads.length}));
      samples.push(actual);
      assert.equal(actual.reads,0,'opening a note must not measure every editable paragraph');
      assert.equal(actual.previews,0,'offscreen photos must not start decoding on open');
      assert.ok(await body.locator('.paragraph').count()>100);
      assert.equal(await body.locator('table').count(),10);
      assert.equal(await body.locator('img').count(),12);
      assert.equal(await grid.locator('img').count(),12);
    }
    await button('打开帮你记').first().click();
    await open();
    assert.equal(await paragraph.textContent(),original);
    assert.equal(await page.evaluate(()=>window.writes),0);
    // Hold the native decoder open while navigating away. Waiting grid rows
    // must release their slots without starting stale conversions.
    await page.evaluate(()=>{window.hold=new Promise(r=>window.resume=r)});
    await scrollToGrid();
    await page.waitForFunction(()=>window.running===2);
    const first=grid.locator('.qn-media-image').first();
    await first.locator('.qn-media-open').click();
    await page.locator('.qd-visual-lightbox').getByText('正在读取图片').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.qd-visual-lightbox').waitFor({state:'detached'});
    assert.equal(await first.locator('.qn-media-open').evaluate(el=>el===document.activeElement),true);
    await back.click();await entry.waitFor();
    await page.evaluate(()=>{window.resume();window.hold=undefined});
    await page.waitForFunction(()=>!window.running);
    const abandoned=await page.evaluate(()=>window.reads);
    assert.ok(abandoned.length<=3,'only two started previews and the returning directory cover may load');
    assert.ok(abandoned.every(r=>!r.enlarged));
    await open(true);
    await scrollToGrid();
    await page.waitForFunction(()=>document.querySelectorAll('.chatHistory .qn-numbered img[src]').length>=9);
    const image=first.locator('img');
    assert.equal(await image.evaluate(node=>node.naturalWidth),80);
    assert.ok(await page.evaluate(()=>window.reads.every(r=>!r.enlarged)));
    await first.locator('.qn-media-open').click();
    await page.waitForFunction(()=>document.querySelector('.qd-visual-lightbox img')?.naturalWidth===720);
    await page.keyboard.press('Escape');
    await page.locator('.qd-visual-lightbox').waitFor({state:'detached'});
    await first.hover();
    await first.locator('.qn-media-copy').click();
    await page.waitForFunction(()=>window.copied===720);
    const media=await page.evaluate(()=>({reads:window.reads,peak:window.peak}));
    assert.equal(media.peak,2);
    assert.ok(media.reads.every(r=>r.noteId===note.id&&(!r.enlarged||r.id===note.attachments[0].id)));
    assert.equal((await saved()).body,note.body);
    // Reconcile actual edits, including a browser line break. A controlled
    // child would reset the caret here or lose text on undo and re-open.
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText('补充');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.insertText('末行');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].body.includes('补充\n末行'),key);
    const amended=(await saved()).body;
    assert.equal(amended,note.body.replace(original,original+'补充\n末行'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(value=>document.querySelector('.bodyContent p.editable')?.textContent===value,original);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(()=>document.querySelector('.bodyContent p.editable')?.textContent.includes('末行'));
    await back.click();
    await open();
    assert.equal((await saved()).body,amended);
    assert.equal(await paragraph.textContent(),original+'补充');
    assert.equal(await body.locator('p.editable').nth(1).textContent(),'末行');
    assert.deepEqual((await saved()).attachments,note.attachments);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({characters:note.body.length,samples,peak:media.peak,copyWidth:720,abandoned:abandoned.length}));
  }finally{await context.close()}
}
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
try{await run(browser)}finally{await browser.close()}
