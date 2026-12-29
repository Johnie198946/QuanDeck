// Run against a local production build. No project data or remote images.
// A large mixed manuscript near the existing saved-document size limit.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {homedir,loadavg} from 'node:os';
import {join,resolve,sep} from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const build=resolve(process.env.QUANDECK_BUILD||'dist');
const key='quandeck.personal-knowledge.v1';
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
// Also exercise local JPEG attachments, interleaved with extra cards.
const dense=process.env.QUANDECK_STRESS==='1';
const photoCount=dense?36:24;
const images=[],data={};
const guides=Object.values(JSON.parse(await readFile('src/data/atlasGuides/c.json','utf8')));
for(const guide of guides){
 const p=guide.photos?.find(p=>p.preview&&p.page&&p.url&&!data[p.url]);
 if(!p)continue;
 images.push({subject:guide.name,url:p.url,page:p.page,credit:p.credit});
 data[p.url]='data:image/webp;base64,'+(await readFile('public/travel/'+p.preview+'.webp')).toString('base64');
 if(images.length===photoCount)break;
}
assert.equal(images.length,photoCount);
const intro='日落和电影之间，留**十分钟**给海浪。';
function manuscript(){
 const at=new Date().toISOString(),title='城市与海岸影像手记';
 const attachments=dense?images.slice(24).map(({subject},i)=>({id:'local-'+i,type:'image/jpeg',name:subject+'.jpg',size:2097152})):[];
 const sections=Array.from({length:12},(_,i)=>{
   const fence='```';
   const card=(id,fields)=>fence+'quandeck\n'+
     JSON.stringify({id:id+i,kind:'sentence',fields,steps:[]})+'\n'+fence;
   const pictures=images.slice(i*2,i*2+2);
   return ['## 第 '+(i+1)+' 章　'+pictures[0].subject,
     card('day',{text:'上午 09:00 '+pictures[0].subject+'，下午 14:00 '+pictures[1].subject,template:'day',checks:'',media:{pictures}}),
     '| 时间 | 画面 | 景别 |\n| :---- | :---: | ---: |\n| 上午 | 临水的建筑 | 全景 |\n| 傍晚 | 波光与倒影 | 近景 |',
     card('todo',{text:'待办：备好偏振镜；检查存储卡；记录收声位置',template:'todo',checks:'010'}),
     '- [x] 记录开拍时间\n- [ ] 核对光线和焦距\n- [ ] 备份素材',
     ...dense?['!['+attachments[i].name+'](attachment:'+attachments[i].id+')',
       ...Array.from({length:5},(_,j)=>card('extra-'+j+'-',{text:'拍摄记录 '+(j+1)+'，午后复拍一组远景',template:'memo',checks:''}))]:[]];
 });
 const prose='沿着靠水的一侧向前走，留意屋檐投下的阴影。傍晚从桥边回望，水面会把灯影拉得很长。摄影师留在原地，录音师往前走到码头，再隔一段距离收一次环境音。';
 const body=()=>[intro,...sections.flat()].join('\n\n');
 let i=0;
 while(body().length<48800){
   const section=sections[i%sections.length];
   section.splice(1+Math.floor(section.length/2),0,(i%4?'记录':'**收声**')+' '+(++i)+'　'+prose);
 }
 const text=body();
 assert.ok(text.length<49100);
 return {note:{id:'paper-mixed',title,body:text,revision:2,createdAt:at,updatedAt:at,history:[],expansions:[],attachments,
   studio:{kind:'note',manual:true,fromExisting:true,seed:title,work:{refs:[]},turns:[],clips:[],favorites:[]}},paragraphs:i,characters:i*prose.length};
}
const {note,paragraphs,characters}=manuscript();
function stat(arr){
 assert.ok(arr.length);
 const sorted=arr.slice().sort((a,b)=>a-b);
 const p=n=>Math.round(sorted[Math.ceil(n*sorted.length)-1]*10)/10;
 return {n:arr.length,median:p(.5),p95:p(.95),max:p(1),over50:arr.filter(v=>v>50).length};
}
async function run(browser,trial){
 const context=await browser.newContext({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
 try{
   const page=await context.newPage(),errors=[];
   page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
   await context.route('**/*',route=>{
     const url=new URL(route.request().url());
     if(url.origin!==base)return route.abort();
     const file=resolve(build,'.'+(url.pathname==='/'?'/index.html':url.pathname));
     if(!file.startsWith(build+sep))return route.abort();
     return route.fulfill({path:file}).catch(()=>route.abort());
   });
   await page.addInitScript(({note,key})=>{
     localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
   },{note,key});
   await page.goto(base);
   const button=name=>page.getByRole('button',{name,exact:true});
   await button('打开帮你记').first().click();await button(note.title).first().waitFor();
   await page.evaluate(async ({key,data,attachments,images})=>{
     const files=new Map();
     // Local photos stand in for the bytes supplied by the desktop bridge.
     for(const [i,file] of attachments.entries()){
       const picture=new Image();picture.src=data[images[24+i].url];await picture.decode();
       const canvas=document.createElement('canvas');
       canvas.width=picture.naturalWidth;canvas.height=picture.naturalHeight;
       canvas.getContext('2d').drawImage(picture,0,0);
       const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
       files.set(file.id,new Uint8Array(await jpeg.arrayBuffer()));
     }
     const metrics=window.stats={reads:[],originals:[],writes:[],active:0,peak:0,handling:[],nextFrame:[],long:[],mount:0};
     window.quandeckDesktop={
       readKnowledge:async()=>localStorage.getItem(key),
       compareKnowledge:async(a,b)=>{
         if(a!==localStorage.getItem(key))return false;
         localStorage.setItem(key,b);metrics.writes.push(performance.now());return true;
       },
       readKnowledgePicturePreview:async(note,id,enlarged)=>{
         if(!enlarged)return files.get(id);
         metrics.reads.push(id);metrics.peak=Math.max(++metrics.active,metrics.peak);
         await new Promise(r=>setTimeout(r,24));metrics.active--;return files.get(id);
       },
       readKnowledgeImage:async(note,id)=>{metrics.originals.push(id);return files.get(id)},
       travelPicture:async url=>{
         metrics.reads.push(url);metrics.peak=Math.max(++metrics.active,metrics.peak);
         await new Promise(r=>setTimeout(r,24));metrics.active--;return data[url];
       },
     };
     new PerformanceObserver(list=>metrics.long.push(...list.getEntries().map(x=>Math.round(x.duration))))
       .observe({type:'longtask'});
     document.addEventListener('click',e=>{
       if(!e.target.closest('[data-library-id]'))return;
       const t=performance.now();
       const tick=()=>{
         if(!document.querySelector('.bodyContent'))return requestAnimationFrame(tick);
         requestAnimationFrame(()=>{metrics.mount=Math.round(performance.now()-t)});
       };
       requestAnimationFrame(tick);
     },true);
     document.addEventListener('input',e=>{
       if(!e.target.closest('.bodyContent [contenteditable]'))return;
       const t=performance.now();
       setTimeout(()=>metrics.handling.push(performance.now()-t),0);
       requestAnimationFrame(()=>metrics.nextFrame.push(performance.now()-t));
     },true);
   },{key,data,attachments:note.attachments,images});
   const report={trial,source:note.body.length,paragraphs,characters,load:loadavg()[0]};
   await button(note.title).first().click();
   await page.waitForFunction(()=>window.stats.mount>0);
   const root=page.locator('.paperArea .bodyContent'),line=root.locator('p.paperText').first();
   await page.evaluate(()=>document.fonts.ready);
   await page.waitForTimeout(230);
   Object.assign(report,await page.evaluate(()=>({open:window.stats.mount,photoReadsAtOpen:window.stats.reads.length,
     visibleCharacters:document.querySelector('.bodyContent').textContent.length,
     blocks:document.querySelectorAll('.bodyContent .paragraph').length,
     tables:document.querySelectorAll('.bodyContent table').length,
     cards:document.querySelectorAll('.bodyContent .qsentence-card').length,
     tasks:document.querySelectorAll('.bodyContent .listBlock').length})));
   console.log('opened',JSON.stringify(report));
   assert.equal(report.tables,12);assert.equal(report.cards,dense?84:24);assert.equal(report.tasks,12);
   assert.equal(await line.textContent(),intro.replaceAll('**',''));
   assert.equal(await page.evaluate(()=>window.stats.writes.length),0);
   await line.evaluate(el=>{el.focus();getSelection().collapse(el,el.childNodes.length)});
   await page.evaluate(()=>{window.stats.long=[]});
   const phrase='山脚的风声很轻，芦苇贴着水面缓慢摇晃。';
   for(const ch of phrase+phrase)await page.keyboard.insertText(ch);
   await page.waitForFunction(({key,phrase})=>JSON.parse(localStorage.getItem(key)).notes[0].body.includes(phrase+phrase),{key,phrase});
   await page.waitForTimeout(100);
   const metrics=await page.evaluate(()=>window.stats);
   Object.assign(report,{input:stat(metrics.handling),nextFrame:stat(metrics.nextFrame),typingLongTasks:metrics.long,writes:metrics.writes.length});
   console.log('typed',JSON.stringify(report));
   assert.equal(metrics.nextFrame.length,phrase.length*2);
   const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].body,key);
   assert.ok(saved===note.body.replace(intro,intro+phrase+phrase),saved.slice(0,80));
   await line.evaluate(el=>{
     const node=el.querySelector('strong').firstChild;
     getSelection().setBaseAndExtent(node,0,node,node.length);
     el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
   });
   await root.locator('.paperFormat').waitFor();
   const trials=await root.evaluate(async root=>{
     const samples=[];
     const painted=async visible=>{
       const deadline=performance.now()+1600;
       do{
         await new Promise(resolve=>requestAnimationFrame(resolve));
         const trial=root.querySelector('.paperTrial');
         if(visible?trial&&trial.getBoundingClientRect().height>0:!trial)return;
       }while(performance.now()<deadline);
       throw Error('Preview did not settle: '+visible);
     };
     for(let i=0;i<12;i++){
       const t=performance.now(),button=root.querySelector('[data-style='+['mark','quote','heading'][i%3]+']');
       button.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
       await painted(true);
       samples.push(performance.now()-t);
       button.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse'}));
       await painted(false);
     }
     return samples;
   });
   report.hover=stat(trials);
   await page.keyboard.press('Escape');
   const scroller=page.locator('.paperArea .pageScroll');
   const scroll=await scroller.evaluate(async el=>{
     const frames=[];
     let start=performance.now();
     for(let i=0;i<100;i++){
       el.scrollTop=Math.round((el.scrollHeight-el.clientHeight)*i/99);
       await new Promise(resolve=>requestAnimationFrame(resolve));
       const now=performance.now();if(i)frames.push(now-start);start=now;
     }
     return frames;
   });
   report.scrollFrame=stat(scroll);
   await page.waitForFunction(n=>window.stats.reads.length>=n&&!window.stats.active&&
     [...document.querySelectorAll('.bodyContent img')].filter(i=>i.naturalWidth>0).length>=n,photoCount);
   Object.assign(report,await page.evaluate(()=>({peakImageReads:window.stats.peak,photoReads:window.stats.reads.length,
     uniquePhotos:new Set(window.stats.reads).size,loadedImages:[...document.querySelectorAll('.bodyContent img')].filter(i=>i.naturalWidth>0).length})));
   assert.equal(report.uniquePhotos,photoCount);
   assert.equal(report.photoReads,photoCount);
   assert.deepEqual(await page.evaluate(()=>window.stats.originals),[]);
   if(dense){
     const zoom=root.getByRole('button',{name:'放大图片 '+note.attachments.at(-1).name,exact:true});
     await zoom.click();
     await page.waitForFunction(()=>document.querySelector('.qd-visual-lightbox img')?.naturalWidth>0&&window.stats.originals.length>0);
     assert.deepEqual(await page.evaluate(()=>window.stats.originals),[note.attachments.at(-1).id]);
     await button('关闭图片').click();
   }
   const persisted=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].body,key);
   assert.equal(persisted,saved,'Trials, scrolling and photo zoom must never alter the manuscript');
   await scroller.evaluate(el=>{el.scrollTop=0});
   await page.locator('.qd-writing .crumb').first().click();
   await button(note.title).first().waitFor();
   await page.evaluate(()=>{window.stats.mount=0});
   await button(note.title).first().click();await page.waitForFunction(()=>window.stats.mount>0);
   report.reopen=await page.evaluate(()=>window.stats.mount);
   assert.equal(await line.textContent(),intro.replaceAll('**','')+phrase+phrase);
   assert.deepEqual(errors,[]);
   console.log('sample',JSON.stringify(report));
   if(!process.env.QUANDECK_PERF_BASELINE){
     assert.ok(report.photoReadsAtOpen<12,'Distant albums must not decode on open');
     assert.ok(report.peakImageReads<=2,'Limit concurrent image work');
     assert.equal(report.loadedImages,photoCount);
   }
 }finally{await context.close()}
}
const browser=await chromium.launch({executablePath:join(homedir(),'.codex/browser-tests/chromium')});
try{for(let j=1;j<=Number(process.env.QUANDECK_TRIALS||1);j++)await run(browser,j)}finally{await browser.close()}
