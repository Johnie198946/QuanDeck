import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {openProjectReading} from './fixtures/open-project-reading.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4319';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/note-header';
const title = '周末散步摄影手记';
const sections = [
  ['出发前', '包里放一台相机、一块备用电池和一瓶水。先走熟悉的小路，看看清晨的光落在哪里。'],
  ['河边的倒影', '等一艘船慢慢经过，拍下水面刚刚散开的波纹。绕到桥的另一头，让两岸的树梢都在画面里。'],
  ['巷口早餐', '在早餐铺的窗边坐一会儿，记下杯沿上的高光。蒸汽散开以后，再补拍摊主摆碗的手。'],
  ['街角的小店', '从侧面看橱窗的反光，稍微改变站位就能避开玻璃里的自己。给招牌和门前的自行车各拍一张。'],
  ['石桥上的风', '顺着石阶走上桥，把栏杆放在画面下方。等骑车的人经过，留一点远处河面的空白。'],
  ['午后的树荫', '树叶在风里转动，墙上的影子也跟着变。站在同一个位置多等一会儿，比较三张照片里光斑的形状。'],
];
const body = Array.from({length: 5}, (_, day) => {
  return sections.map(([heading, paragraph]) => '## ' + heading + '\n\n' + paragraph + '\n\n' +
    '第' + (day + 1) + '次记录，回家后挑选一张照片，写下最想保留的细节。').join('\n\n');
}).join('\n\n');

await mkdir(output, { recursive:true });
await withBrowser(async newPage=>{
  for (const viewport of [{width:1440,height:900}, {width:390,height:844}]) {
    const page = await newPage({ viewport });
    page.setDefaultTimeout(13000);
    const errors = [];
    page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    await page.addInitScript(({title,body})=>{
      Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
        getCurrentPosition(success) {success({coords:{latitude:35.6927,longitude:139.7541,accuracy:100}});}
      }});
      if(localStorage.getItem('quandeck.personal-knowledge.v1'))return;
      const at = '2026-11-25T07:00:00Z';
      localStorage.setItem('quandeck.personal-knowledge.v1', JSON.stringify({schema:1, decisions:[], notes:[
        {id:'walk',title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
      ]}));
    },{title,body});
    await page.goto(origin);
    await page.getByRole('navigation',{name:'主导航'}).waitFor();
    await page.evaluate(async()=>{
      const {localDataSource}=await import('/src/data/repository.ts');
      const {projectId}=await localDataSource.createProject({name:'摄影手记测试'});
      const key='quandeck.personal-knowledge.v1';
      const library=JSON.parse(localStorage.getItem(key));
      library.notes.find(note=>note.id==='walk').specProjectId=projectId;
      localStorage.setItem(key,JSON.stringify(library));
    });
    await page.reload();
    await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记'}).click();
    await page.locator('.qds-start:not(.compact)').waitFor();
    await openProjectReading(page,title);
    const heading = page.getByRole('textbox',{name:'笔记标题'});
    const toolbar = page.getByRole('toolbar',{name:'笔记格式'});
    const share = page.getByRole('button',{name:'分享笔记'});
    await heading.waitFor();
    assert.equal(await heading.inputValue(), title);
    const controls=page.getByRole('group',{name:'地点与更新时间'});
    const offset=await controls.evaluate(group=>{
      const r=group.getBoundingClientRect(), h=group.closest('header').getBoundingClientRect();
      return Math.abs(r.left+r.width/2-h.left-h.width/2);
    });
    assert.ok(offset<=1,'the note controls align with the content header midpoint');

    const editor=page.getByRole('textbox',{name:'笔记正文'});
    const reading=page.locator('.qr-reading-main').filter({has:editor});
    await page.getByRole('tab',{name:'地图',exact:true}).click();
    await page.getByRole('button',{name:'使用当前位置',exact:true}).click();
    const place=page.getByRole('button',{name:'查看地点或路线 · 当前位置 · 东京附近',exact:true});
    await place.click();
    await page.getByRole('region',{name:'当前位置区域地图'}).waitFor();
    const scrollPosition=()=>reading.evaluate(el=>el.scrollTop);
    const viewportBox=await reading.boundingBox();
    await page.mouse.move(viewportBox.x+viewportBox.width/2,viewportBox.y+viewportBox.height/2);
    const headerPositions=[];
    for (const delta of [900,720]) {
      const before=await scrollPosition();
      await page.mouse.wheel(0,delta);
      await page.waitForFunction(({box,y})=>box.scrollTop>=y,{box:await reading.elementHandle(),y:before+delta-2});
      const positions=[];
      for(const control of [heading,place,share]) {
        const y=await control.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) ? r.top : null;
        });
        assert.ok(y!==null && y>=0,'the note header control remains visible and reachable');
        positions.push(y);
      }
      headerPositions.push(positions);
    }
    assert.ok(headerPositions[0].every((y,i)=>Math.abs(y-headerPositions[1][i])<=1),'title, location and share stay pinned above the scrolling note');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the page fits the viewport');
    assert.equal((await share.innerText()).trim(),'');
    assert.ok(await share.locator('svg').isVisible());
    assert.ok(await share.evaluate(button=>{
      const box=button.getBoundingClientRect(),style=getComputedStyle(button);
      return Math.min(box.width,box.height)>=24 && Math.max(box.width,box.height)<=44 &&
        parseFloat(style.borderRadius)>=Math.max(box.width,box.height)/2 && parseFloat(style.borderTopWidth)>0;
    }),'share uses the compact outlined circular action');
    await page.screenshot({path:path.join(output,'notes-scrolled-'+viewport.width+'.png'),animations:'disabled'});

    await page.evaluate(()=>{
      window.shareCalls = [];
      window.quandeckDesktop = {
        platform:'darwin',readKnowledge:async()=>localStorage.getItem('quandeck.personal-knowledge.v1'),
        shareKnowledgeNote:async payload=>{window.shareCalls.push(payload);return true;},
      };
    });
    const pinnedScroll = await scrollPosition();
    const shareBox = await share.boundingBox();
    await page.mouse.click(shareBox.x+shareBox.width/2, shareBox.y+shareBox.height/2);
    await page.waitForFunction(()=>window.shareCalls.length>0);
    const shared = await page.evaluate(()=>{delete window.quandeckDesktop;return window.shareCalls;});
    assert.equal(shared.length,1);
    assert.equal(shared[0].noteId,'walk');
    assert.equal(shared[0].title,title);
    assert.match(shared[0].text,/石桥上的风/);
    const sharedScroll = await scrollPosition();
    assert.ok(Math.abs(sharedScroll-pinnedScroll)<=5, 'Sharing moved the viewport from '+pinnedScroll+' to '+sharedScroll);

    const selectedText=await editor.evaluate(editor=>{
      const bounds=editor.closest('.qr-reading-main').getBoundingClientRect();
      editor.focus({preventScroll:true});
      for (const p of editor.querySelectorAll('p')) {
        const r=p.getBoundingClientRect();
        if(r.top<bounds.top+10 || r.bottom>Math.min(bounds.bottom,innerHeight)-12 ||
           !p.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))continue;
        const text=document.createTreeWalker(p,NodeFilter.SHOW_TEXT).nextNode();
        if(!text || text.length<3)continue;
        const range=document.createRange();
        range.setStart(text,0);range.setEnd(text,3);
        const selection=window.getSelection();
        selection.removeAllRanges();selection.addRange(range);
        return selection.toString();
      }
      throw Error('No readable paragraph below the pinned header');
    });
    await toolbar.waitFor();
    await toolbar.getByRole('button',{name:'加粗',exact:true}).click();
    await page.waitForFunction(text=>[...document.querySelectorAll('.qd-writer-content :is(b,strong)')].some(node=>node.textContent===text),selectedText);
    assert.ok((await heading.boundingBox()).y>=-1);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({viewport:viewport.width,scroll:pinnedScroll,positions:headerPositions,iconShareCalls:shared.length,formatApplied:true}));
    await page.close();
  }
});
