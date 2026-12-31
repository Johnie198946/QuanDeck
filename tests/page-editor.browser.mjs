import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/page-editor';
await mkdir(out,{recursive:true});
const key='quandeck.personal-knowledge.v1',title='从街角出发 · 春季开放日策划';
const chapters=['让老街成为一间开放的工坊','一条路串起四个体验点','从旧木料到第一件作品','开放日里的亲子客群','沿街店铺如何参与共创','一小时的木作体验','志愿者分工与现场引导','互动装置与观众共创','场地安排与动线设计','开场前的联排与检查','怎样记录每一件小作品','周末的社区共创市集','口述故事与老照片','下一站，与邻居一起出发'];
const body=['春季开放日希望让第一次参加的邻居，也能在一小时内带走一件自己做的作品。','## 一、从街角出发','### 1. 我们想做怎样的开放日','从街口的一张旧木凳开始，用一条步行路线串起四家工坊。沿途的创作者会介绍材料和工具，邻居也能带着自己的问题加入。','### 2. 第一次来就能参与','每个站点留下一张小卡片，参与者跟着卡片穿过街区，也能自由选择下一站。','## 二、开放日的四个体验点','### 1. 在木工房认识一块木头','一张工作台，两位志愿者。大家先看讲师示范，再试着打磨手里的木料。','### 2. 在印刷室为作品做一张名片','用一行短句给作品起名，盖上当天的纪念章。','## 三、演示文稿大纲',...chapters.map((t,i)=>'### P'+(i+1)+' '+t+'\n\n讨论讲述顺序，确认本页需要的材料。')].join('\n\n');
const content='结论：一次开放日，让路过的人也能成为创作者。\n\n- 串起街边四个手作空间，自由选择参观路线。\n- 讲师分时段示范，给第一次尝试的来访者留出时间。\n- 自己完成的作品和印着日期的卡片可以带回家。\n\n画面：用步行路线连接四个体验点。\n\n素材：街区平面图、现场手作照片、工坊地址。';

const render=(titles,tag='')=>titles.map((name,i)=>'## P'+(i+1)+' '+name+'\n\n'+content+tag).join('\n\n');
const next=chapters.slice(0,8).concat('活动后的回访');
const base=readTravelReceipt({});
await withIsolatedPage({viewport:{width:1920,height:965},locale:'zh-CN',reducedMotion:'no-preference'},async page=>{
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(90000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const tab=name=>page.getByRole('tab',{name,exact:typeof name==='string'});
  const rail=page.getByRole('tablist',{name:'笔记分页'});
  const modal=page.getByRole('dialog',{name:'管理页面'});
  const list=modal.locator('.qnp-list');
  const row=i=>list.locator('[data-page="page'+i+'"]');
  const search=modal.getByLabel('搜索页面标题');
  const book=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0].pageBook,key);
  const visible=async()=>(await book()).items.filter(p=>!p.hidden);
  const shot=async label=>{
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    await page.screenshot({path:out+'/'+label+'.png',animations:'disabled'});
  };
  const open=async()=>{
    await button('帮你记').first().click();
    if(!await button('安排工作').isVisible())await button(title).first().click();
    await tab('对话').click();
    await rail.waitFor();
  };
  async function lift(i,j){
    await row(i).hover();
    await list.evaluate(el=>el.scrollTop=0);
    const frame=await list.boundingBox();
    const a=await row(i).boundingBox(),b=await row(j).boundingBox();
    for(const r of [a,b])assert.ok(r.y>frame.y+32&&r.y+r.height<frame.y+frame.height-32,'use two visible rows, clear of the auto-scroll area');
    await page.mouse.move(a.x+136,a.y+a.height/2);
    await page.mouse.down();
    await page.mouse.move(b.x+136,b.y+b.height/2,{steps:10});
  }
  try{
    await page.addInitScript(({key,title,body,chapters,content,base,answer})=>{
      if(localStorage.getItem(key))return;
      const at=new Date().toISOString(),noteId='open-day',question='把开放日路线做成 14 页 PPT 大纲。';
      const turn={id:'draft',at,mode:'note',question,memoryScope:'',result:{
        requestId:'draft',noteId,mode:'note',revision:1,at,stats:[],sourceIds:[],raw:answer,shape:{...base,answer},
      }};
      const studio={kind:'note',manual:true,fromExisting:true,seed:title,turns:[turn],clips:[],favorites:[],work:{refs:[]}};
      const pageBook={version:1,items:chapters.map((title,i)=>({
        id:'page'+i,title,body:content,outlineNumber:i+1,from:{turnId:'draft'},version:1,updatedAt:at,
      }))};
      const note={id:noteId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],studio,pageBook};
      localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
    },{key,title,body,chapters,content,base,answer:render(chapters)});
    await openWorkspace(page,url);
    await open();
    await page.locator('.railToc .qd-sailing').waitFor();
    const layout=await page.evaluate(()=>{
      const get=q=>document.querySelector(q);
      const box=q=>get(q).getBoundingClientRect();
      const center=q=>box(q).y+box(q).height/2;
      return {toolbar:box('.paperArea .bar').height,rail:box('.qnp-rail').height,
        icon:Math.abs(center('.pageTabs button')-center('.pageTabs button svg')),
        scroll:get('.pageScroll').scrollHeight-get('.pageScroll').clientHeight,
        overflow:get('.qnp-tabs').scrollWidth-get('.qnp-tabs').clientWidth};
    });
    assert.ok(layout.toolbar<=layout.rail&&layout.icon<2&&layout.scroll>500&&layout.overflow===0,JSON.stringify(layout));
    await shot('writing');
    const toc=page.locator('.railToc .qd-sailing button');
    await toc.nth(3).click();
    await page.locator('.railToc [aria-current=location]').filter({hasText:'开放日的四个体验点'}).waitFor();
    await page.waitForFunction(()=>{
      const box=document.querySelector('.pageScroll'),h=box.querySelectorAll('.paragraph[data-type=h]')[3];
      return box.scrollTop>100&&h.getBoundingClientRect().top-box.getBoundingClientRect().top<70;
    });
    await toc.nth(19).click();
    await page.waitForFunction(()=>{
      const box=document.querySelector('.pageScroll');
      return box.scrollTop+box.clientHeight>=box.scrollHeight-3;
    });
    await page.locator('.railToc [aria-current=location]').filter({hasText:'口述故事'}).waitFor();
    await button('文档目录',page.locator('.railToc')).click();
    await page.waitForFunction(()=>document.querySelector('.pageScroll').scrollTop<4);
    await button('管理页面').click();
    await search.waitFor();
    assert.equal(await search.evaluate(el=>document.activeElement===el),true);
    assert.equal(await modal.getByRole('button',{name:/前移|后移|删除 /}).count(),0);
    await shot('manage');
    await search.fill('第 14 页');
    assert.equal(await list.locator('[data-page]').count(),1);
    await search.press('Escape');
    assert.equal(await search.inputValue(),'');
    assert.ok(await modal.isVisible());
    await search.fill('工坊');
    assert.equal(await list.locator('[data-page]').count(),1);
    await button('清空搜索',modal).click();
    await search.fill('P06');
    await search.press('ArrowDown');
    assert.ok(await row(5).evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Enter');
    await modal.waitFor({state:'hidden'});
    const head=page.getByLabel('子页标题',{exact:true});
    await head.waitFor();
    assert.equal(await head.inputValue(),chapters[5]);
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(()=>{const el=document.querySelector('.qnp-tabs');return el.clientWidth>=el.scrollWidth});
    await shot('page');
    await button('管理页面').click();
    await lift(5,1);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.ok(await modal.isVisible());
    assert.equal((await book()).version,1);
    await lift(5,1);
    assert.ok(await row(5).evaluate(el=>el.hasAttribute('data-lifted')));
    await shot('drag');
    await page.mouse.up();
    await tab(/第 2 页 · 一小时/).waitFor({state:'attached'});
    assert.ok(await modal.isVisible());
    assert.equal((await book()).version,2);
    assert.deepEqual((await visible()).slice(0,4).map(p=>p.id),['page0','page5','page1','page2']);
    await row(5).press('Alt+ArrowDown');
    await tab(/第 3 页 · 一小时/).waitFor({state:'attached'});
    await lift(5,4);
    await page.mouse.up();
    await tab(/第 6 页 · 一小时/).waitFor({state:'attached'});
    await button('关闭管理页面').click();
    assert.equal(await head.inputValue(),chapters[5]);
    await page.reload();await open();
    assert.deepEqual((await visible()).map(p=>p.title),chapters);
    await page.evaluate(({base,answer,key})=>{
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,json)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,json);return true;
        },
        onNoteAnswerProgress:()=>()=>{},prepareAssistant:async()=>{},
        composeStudio:async({requestId,noteId,revision,mode})=>({
          requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],raw:answer,
          stats:[{provider:'codex',requestId,model:'fixture'}],shape:{...base,answer},
        }),
      };
    },{key,base,answer:render(next,' 更新稿')});
    const field=page.locator('#work-prompt');
    await field.fill('请把这份 PPT 压缩到 9 页，给出最新的逐页大纲。');
    await field.press('Enter');
    await tab(/第 9 页 · 活动后/).waitFor();
    assert.equal((await visible()).length,9);
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.match((await visible())[0].body,/更新稿/);
    assert.equal(await page.getByRole('group',{name:'大纲页码'}).count(),1);
    await page.getByText('历史大纲 · 14 页',{exact:true}).waitFor();
    await shot('revised');
    await button('管理页面').click();
    await button('撤销大纲更新',modal).click();
    await tab(/第 14 页 · 下一站/).waitFor();
    assert.deepEqual((await visible()).map(p=>p.title),chapters);
    const reapply=button('用这版更新大纲');
    await reapply.click();
    await tab(/第 9 页 · 活动后/).waitFor();
    assert.equal((await visible()).length,9);
    await button('管理页面').click();
    await button('更新大纲',modal).click();
    const builder=page.getByRole('dialog',{name:'更新大纲'});
    await button('粘贴标题',builder).click();
    await builder.getByLabel('每行一个标题').fill(next.slice(0,4).join('\n'));
    await button('更新大纲',builder).click();
    await builder.waitFor({state:'detached'});
    assert.deepEqual((await visible()).map(p=>p.title),next.slice(0,4));
    assert.match((await visible())[1].body,/更新稿/);
    await tab('主笔记').click();
    await page.setViewportSize({width:1080,height:820});
    await button('文档目录').click();
    await page.locator('dialog[open] .qd-sailing').waitFor();
    await shot('compact-toc');
    await page.keyboard.press('Escape');
    await page.emulateMedia({reducedMotion:'reduce'});
    await tab(/第 3 页 ·/).click();
    await head.waitFor();
    assert.equal(await page.evaluate(()=>document.getAnimations().some(a=>a.id==='qd-change-step')),false);
    const long='城市工作坊的完整说明'.repeat(9);
    await head.fill(long);
    assert.ok(await head.evaluate(el=>el.clientHeight>70&&el.scrollHeight<=el.clientHeight+2));
    await head.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='子页正文');
    await tab('主笔记').click();
    assert.equal((await visible())[2].title,long);
    assert.deepEqual(errors,[]);
    console.log('PASS shared toolbar, responsive sailing contents, page search, cancel, single-write drag, scoped reissue, undo and reapply.');
  }catch(e){
    await shot('failure').catch(()=>{});
    const saved=await book().catch(()=>null);
    console.log('Last book',saved?.version,saved?.items.map(p=>p.title).slice(0,15));
    throw e;
  }
});
