import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173',out=process.env.QUANDECK_UI_OUTPUT;
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
// Use the licensed, bundled photos of these exact locations, never a test
// user's album. Retain each original credit, page and licence in the copy.
const atlas=JSON.parse(await readFile(new URL('../public/travel/atlas-credits.json',import.meta.url),'utf8'));
const photos=await Promise.all(['栂尾高山寺','法然院','真如堂'].map(async name=>{
  const {photo,source}=atlas.find(p=>p.region==='日本·京都'&&p.name===name);
  const key=photo.url.match(/\/([a-f0-9]{64})\.jpg$/)[1];
  const image=await readFile(new URL('../public/travel/'+key+'.webp',import.meta.url));
  return {name,source,photo,data:'data:image/webp;base64,'+image.toString('base64')};
}));
const errors=[],requests=[];
await withIsolatedContexts(async newContext=>{
  const context=await newContext({viewport:{width:1280,height:860},locale:'zh-CN'});
  const app=await context.newPage();
  await app.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await app.goto(origin,{timeout:60000});
  await app.locator('.qds-start.compact').waitFor({timeout:45000});
  const [book,blank,long,linked,pair]=await app.evaluate(async photos=>{
    const {newStudio}=await import('/src/data/studioStore.ts');
    const {planFromResult}=await import('/src/data/travelStudio.ts');
    const {exportStudio,linkedHandbook}=await import('/src/data/studioExport.ts');
    const {fieldPaper}=await import('/ui/workbench/studio/fieldPaper.ts');
    const title='京都山行 · 雨后访寺',at='2031-05-18T00:00:00Z',studio=newStudio(title,true);
    Object.assign(studio,{trip:{destination:'京都',days:3,when:'初夏',companions:'独行'},activePlanId:'stroll',planning:true});
    const chapters=['杉林深处','山门下的雨声','隔着屋檐看塔'];
    const essays=[
      '一早往栂尾去。把相机留在包里，先沿着杉树间的小路走一遍。回程再找找，哪一处树影最像一扇窗。',
      '从山门往回望，石阶把一片亮绿送到眼前。若是下雨，就在檐下听一阵雨，等苔上的水珠慢慢聚起来。',
      '留一页纸给屋檐和远处的塔。先画檐角那条斜线，等光从云里出来，再补上瓦片的颜色。'
    ];
    const notes=['带一支软铅笔，记下杉树的颜色。','别忘了在门前收伞。','回去之前，挑一张明信片寄给自己。'];
    const result={mode:'plan',requestId:'stroll',noteId:'walk',revision:1,at,sourceIds:['walk@1'],raw:'',stats:[],
      shape:{title,area:'京都',start:'2031-05-18',answer:'在京都的山寺慢行。',assumptions:[],check:[],document:'',
        places:photos.map(({name},i)=>['p'+i,name,'日本·京都','山寺',chapters[i],'s'+i,name,null,null,'','']),
        profiles:photos.map(({name,photo},i)=>({id:'p'+i,address:'京都',intro:essays[i],history:'',play:chapters[i],
          season:'',fee:'',transport:'',hours:'',booking:'',tips:notes[i],photos:[photo],links:[],sources:'s'+i})),
        sources:photos.map(({name,source},i)=>['s'+i,name,source]),legs:[],tables:[],flights:[],
        days:photos.map(({name},i)=>({name:chapters[i],base:'京都',tip:'',food:'',
          events:[['09:30','11:30','visit',name,'','',essays[i],'p'+i,'s'+i,'plan','','']]}))}};
    studio.turns=[{id:'stroll',at,question:'每天只选一间寺院，留出时间写生。',mode:'plan',applied:true,result}];
    const plan=planFromResult(result,undefined,studio);
    plan.days.forEach((d,i)=>d.items[0].travelerNote=notes[i]);
    plan.days[0].items[0].journey.personalFare={amount:1000,currency:'JPY',unit:'person'};
    const body='初夏的京都，一场雨把山洗得很近。\n\n这回只带一本速写簿。每天走进一座寺院，沿着山路慢慢画。三天以后，想看看纸上会留下哪几种绿。\n\n行程样张，时间和个人预算仅作排版示例。';
    const note={id:'walk',title,body,revision:1,createdAt:at,updatedAt:at,studio,attachments:[],history:[],expansions:[],projectTripPlan:plan};
    const images=new Map(photos.map(({photo,data})=>[photo.url,data]));
    const render=(n,pictures)=>exportStudio(n,'html',pictures,undefined,undefined,fieldPaper);
    const minimal={...note,studio:{...studio,turns:[],planning:false,activePlanId:undefined},projectTripPlan:undefined};
    return [render(note,images),render(minimal,new Map()),
      render({...note,title:'雨后的京都 · 2031 年 5 月 18 日 / JR 206 ｜ 慢慢走进三座山寺与林间的长长石阶'},new Map()),
      linkedHandbook(note,images,undefined,undefined,fieldPaper),
      render(note,new Map([...images].slice(0,2)))];
  },photos);
  assert.ok(book.slice(book.indexOf('<style>'))===linked.slice(linked.indexOf('<style>')),'same pictures and layout, distinct connection policies');
  assert.doesNotMatch(book,/<script|<img [^>]*src="https?:|#site-1/);
  for(const {photo} of photos){
    assert.ok(book.includes(photo.page));
    assert.ok(book.includes(photo.credit));
    assert.ok(book.includes(photo.license));
  }
  if(out)await writeFile(out+'/山野图志样张.html',book);
  const probe=async({width,height},html,verify,motion='reduce')=>{
    const device=await newContext({offline:true,locale:'zh-CN',viewport:{width,height},reducedMotion:motion});
    try{
      const page=await device.newPage();
      page.setDefaultTimeout(6000);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>requests.push(r.url().slice(0,80)));
      await page.setContent(html);
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await Promise.all([...document.images].map(img=>{img.loading='eager';return img.decode()}));
      });
      const shot=async name=>{if(out)await page.screenshot({path:out+'/field-'+name+'-'+width+'.png',animations:'disabled'})};
      const metrics=await page.evaluate(()=>({
        fits:document.documentElement.scrollWidth<=innerWidth+1,
        dead:[...document.querySelectorAll('a[href^="#"]')].map(a=>a.getAttribute('href')).filter(h=>!document.getElementById(h.slice(1))),
        fonts:[...document.fonts].map(f=>[f.family,f.status]),
        motion:getComputedStyle(document.querySelector('h1')).animationName,
        style:getComputedStyle(document.querySelector('.note-body')).lineHeight
      }));
      assert.equal(metrics.fits,true,'width '+width);
      assert.deepEqual(metrics.dead,[]);
      assert.deepEqual(metrics.fonts,[['FieldInk','loaded']]);
      assert.equal(metrics.motion,motion==='reduce'?'none':'field-title');
      assert.equal(metrics.style,width<=670?'28px':'30px');
      await verify(page,shot);
    }finally{await device.close()}
  };
  for(const width of [1440,880,390,320]){
    await probe({width,height:width>400?900:812},book,async (page,shot)=>{
      const $=s=>page.locator(s);
      assert.equal(await $('.field-columns span').first().evaluate(e=>getComputedStyle(e).writingMode),'vertical-rl');
      assert.equal(await $('.field-strip a').count(),3);
      assert.equal(await $('.field-pause,.field-caption:not([data-shot="0"])').evaluateAll(els=>els.every(el=>!el.getClientRects().length)),true);
      assert.equal(await $('.cover').evaluate(el=>el.getAnimations({subtree:true}).length),0);
      assert.equal(await $('article[id^=day]').count(),3);
      assert.equal(await $('article[id^=site]').count(),3);
      assert.match(await $('body').innerText(),/1,?000/);
      await shot('cover');
      await $('.field-menu').click();
      await $('#chapters:target .field-sheet').waitFor();
      await shot('drawer');
      await $('.field-summary').click();
      await $('#contents:target').waitFor();
      await shot('index');
      await $('#contents a[href="#day2"]').click();
      await $('#day2:target').waitFor();
      assert.ok(await $('#day2 header').evaluate(el=>el.getBoundingClientRect().top<=50));
      await shot('day');
      if(width>810){
        const top=await page.evaluate(()=>scrollY);
        assert.ok(top>page.viewportSize().height);
        assert.ok(await $('.field-menu').evaluate(el=>{
          const box=el.getBoundingClientRect();
          return box.top>=0&&box.bottom<innerHeight&&box.left>document.querySelector('#day2').getBoundingClientRect().right;
        }));
        await $('.field-menu').click();
        await $('.field-close').click();
        await $('#open-contents:target').waitFor();
        assert.ok(await $('.field-menu').evaluate((el,y)=>document.activeElement===el&&Math.abs(scrollY-y)<=1,top));
      }
      await $('#day2 header a').click();
      await $('#contents:target').waitFor();
      await $('.field-strip').evaluate(el=>el.scrollIntoView({block:'center'}));
      await shot('spread');
      await $('.field-strip a').nth(1).click();
      await $('#site1:target').waitFor();
      assert.ok(await $('#site1 header').evaluate(el=>el.getBoundingClientRect().top<=50));
      await shot('site');
      if(width===1440){
        await page.emulateMedia({media:'print'});
        assert.equal(await $('.field-menu').isVisible(),false);
        assert.equal(await $('.field-strip').isVisible(),false);
        assert.equal(await $('.field-brand').isVisible(),true);
        assert.equal(await $('.field-frames img:visible').count(),1);
        assert.equal(await $('.field-pause:visible,.field-drawer:visible').count(),0);
        assert.equal(await $('.cover h1 span').first().evaluate(el=>getComputedStyle(el).writingMode),'horizontal-tb');
        if(out)await page.pdf({format:'A4',printBackground:true,path:out+'/print-proof.pdf',margin:{top:'18mm',bottom:'18mm',left:'16mm',right:'16mm'}});
      }
    });
  }
  await probe({width:320,height:568},long,async (page,shot)=>{
    assert.equal(await page.locator('h1.field-columns,.field-strip').count(),0);
    assert.ok(await page.locator('h1').innerText().then(t=>t.includes('JR 206')));
    await shot('long');
  });
  await probe({width:390,height:844},blank,async (page,shot)=>{
    assert.equal(await page.locator('.field-menu,.field-edge,.field-strip').count(),0);
    assert.equal(await page.locator('.field-mist').count(),1);
    await shot('mist');
  },'no-preference');
  for(const [n,html] of [[2,pair],[3,book]]){
    await probe({width:n===2?390:1280,height:800},html,async page=>{
      const pause=page.getByRole('checkbox',{name:'暂停封面动效'});
      const state=()=>page.locator('.field-frames img').first().evaluate(img=>getComputedStyle(img).animationPlayState);
      assert.equal(await state(),'running');
      await pause.press('Space');
      assert.equal(await state(),'paused');
      // Seek the real CSS animations while paused, including the last-to-first
      // dissolve. Exactly one caption must point at the dominant picture.
      const samples=await page.evaluate(count=>{
        const frames=[...document.querySelectorAll('.field-frames>div')];
        const captions=[...document.querySelectorAll('.field-caption')];
        const animations=[...frames,...captions,...frames.map(f=>f.firstChild)].flatMap(el=>el.getAnimations());
        return Array.from({length:count},(_,i)=>[3,7.6+1,7.6+1.4].map(offset=>{
          for(const animation of animations)animation.currentTime=(7.6*i+offset)*1000;
          const weights=frames.map(f=>Number(getComputedStyle(f).opacity));
          const visible=captions.filter(a=>getComputedStyle(a).visibility==='visible');
          const active=frames[weights.indexOf(Math.max(...weights))];
          const photo=active.firstChild;
          return {i,offset,weights,active:Number(active.dataset.shot),captions:visible.length,
            correct:visible.length===1&&visible[0].textContent.startsWith(photo.alt)&&
              document.querySelector(visible[0].hash+' h2').textContent===photo.alt,
            scale:new DOMMatrix(getComputedStyle(photo).transform).a};
        })).flat();
      },n);
      for(const s of samples){
        const context=JSON.stringify(s);
        assert.equal(s.weights.length,n,context);
        assert.equal(s.active,(s.i+Number(s.offset>8.8))%n,context);
        assert.ok(s.correct,context);
        assert.ok(Math.abs(s.weights.reduce((a,b)=>a+b,0)-1)<.002,context);
        assert.ok(s.scale>1&&s.scale<1.15,context);
        if(s.offset>7.6)assert.equal(s.weights.filter(x=>x>0).length,2,context);
      }
      await pause.press('Space');
      assert.equal(await state(),'running');
      if(n===3&&await page.evaluate(()=>CSS.supports('animation-trigger','--appear play-once')&&CSS.supports('timeline-trigger','--appear view()'))){
        const strip=page.locator('.field-strip');
        const photo=strip.locator('img').first();
        await photo.evaluate(el=>{
          if(el.getAnimations()[0]?.playState!=='paused')throw Error('Photo started below the fold');
        });
        await strip.evaluate(el=>el.scrollIntoView({block:'center'}));
        await page.waitForFunction(()=>document.querySelector('.field-strip img').getAnimations()[0]?.playState==='running');
        const enter=await strip.evaluate(el=>[...el.querySelectorAll('a i')].map(i=>i.getAnimations()[0].effect.getTiming().delay));
        assert.deepEqual(enter,[1500,2000,2500]);
        await page.waitForFunction(()=>document.querySelector('.field-strip img').getAnimations()[0]?.playState==='finished');
        await page.evaluate(()=>scrollTo(0,0));
        await photo.evaluate(el=>el.scrollIntoView({block:'center'}));
        assert.equal(await photo.evaluate(el=>getComputedStyle(el).opacity),'1');
      }
      await page.locator('.field-menu').press('Enter');
      await page.locator('#chapters:target').waitFor();
      assert.equal(await state(),'paused');
      assert.equal(await page.locator('.field-sheet').evaluate(e=>getComputedStyle(e).transitionDuration),'0.7s, 0.7s');
      await page.keyboard.press('Tab');
      assert.ok(await page.locator('.field-close').evaluate(e=>document.activeElement===e));
      await page.locator('.field-days a[href="#day1"]').press('Enter');
      await page.locator('#day1:target').waitFor();
      assert.equal(await state(),'running');
      assert.ok(await page.locator('#day1 h2').evaluate(el=>el.getBoundingClientRect().top<150&&getComputedStyle(el).opacity==='1'));
    },'no-preference');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log('Passed field edition, linked/offline parity, credits, no network, ink headings, navigation, 4 widths, print, reduced motion, two/three-photo dissolves, pause, and keyboard drawer.');
});
