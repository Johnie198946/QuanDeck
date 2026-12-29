// The local app and its actual save/reopen path, with only the Agent reply stubbed.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173',out=process.env.QUANDECK_UI_OUTPUT;
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const guides=(await Promise.all(['c','f'].map(async shard=>Object.values(JSON.parse(await readFile('src/data/atlasGuides/'+shard+'.json','utf8')))))).flat();
const photos=await Promise.all(['兼六园','金泽城','金泽21世纪美术馆'].map(async(subject,i)=>{
 const {preview,...pic}=guides.find(g=>g.name===subject).photos.find(p=>p.preview?.startsWith(['6941b','c47de','0c533'][i]));
 return {pic:{...pic,subject,caption:subject},data:'data:image/webp;base64,'+(await readFile('public/travel/'+preview+'.webp')).toString('base64')};
}));
const browser=await chromium.launch({executablePath:join(homedir(),'.codex/browser-tests/chromium')});
async function run(kind){
 const context=await browser.newContext({viewport:{width:1480,height:950},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await context.newPage(),errors=[];
 page.setDefaultTimeout(6500);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 await context.route('**/*',route=>{
   const location=route.request().url();
   if(new URL(location).origin===url)return route.continue();
   const match=photos.find(row=>row.pic.url===location);
   return match?route.fulfill({body:Buffer.from(match.data.split(',')[1],'base64'),contentType:'image/webp'}):route.abort();
 });
 const title=kind==='objects'?'金泽城采风笔记':['text','polish','dock','phone','legacy','mixed','ime'].includes(kind)?'海边放映夜':kind==='table'?'笔记组件核对记录':'金泽一日漫游';
 const shot=async(name,root=page)=>{if(out){await mkdir(out,{recursive:true});await root.screenshot({path:join(out,name+'.png'),animations:'disabled'})}};
 const paper=page.locator('main.paperArea'),button=(name,root=paper)=>root.getByRole('button',{name,exact:true});
 const field=page.locator('#work-prompt');
 const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
 const waitBody=async text=>page.waitForFunction(({key,text})=>JSON.parse(localStorage.getItem(key)).notes[0].body.includes(text),{key,text});
 const snapshot=()=>page.evaluate(()=>['.assistant','.assistant .chatHistory','#work-prompt'].map(q=>{
   const el=document.querySelector(q),rect=el.getBoundingClientRect(),css=getComputedStyle(el);
   return [q,rect.x,rect.y,rect.width,rect.height,css.font,css.backgroundColor,css.padding,css.borderRadius];
 }));
 const select=async(el,text,offset)=>{
   await el.evaluate((root,{text,offset})=>{
     root.focus();
     const it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
     for(let node=it.nextNode();node;node=it.nextNode()){
       const pos=node.data.indexOf(text);if(pos<0)continue;
       if(offset!=null)getSelection().collapse(node,pos+offset);
       else getSelection().setBaseAndExtent(node,pos,node,pos+text.length);
       root.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return;
     }
     throw Error('Missing phrase '+text);
   },{text,offset});
 };
 async function open(){
   await page.reload();
   await button('帮你记',page).first().click({timeout:45000});
   await button(title,page).first().click();
   await paper.waitFor();
   await page.getByRole('tab',{name:'对话',exact:true}).click();
   await field.waitFor();
   await page.evaluate(({key,kind,photos})=>{
     window.calls=[];
     window.quandeckDesktop={
       readKnowledge:async()=>localStorage.getItem(key),
       compareKnowledge:async(a,b)=>{if(localStorage.getItem(key)!==a)return false;localStorage.setItem(key,b);return true},
       prepareAssistant:async()=>{},onNoteAnswerProgress:()=>()=>{},
       travelPicture:async url=>photos.find(row=>row.pic.url===url)?.data,
       askWorkspaceChat:async()=>{throw Error('unexpected workspace lookup')},
       composeStudio:async r=>{
         window.calls.push({action:r.work?.action,context:r.context,interpret:r.interpret});
         const {mode,noteId,revision,requestId}=r,matrix=kind==='table';
         if(r.interpret)return {noteId,revision,requestId,sourceIds:[noteId+'@'+revision],stats:[],route:'note',draft:false,reuse:false};
         const answer=['polish','mixed'].includes(kind)?'删去重复的时间描述，让句子更轻。':matrix?'最后一列统计的是不同的检查组合，换成「检查组合」更准确。':'金泽城改到 11:30，兼六园和美术馆的时间保持原样。';
         const shape={answer,title:'',area:'',document:'',assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]};
         const work={answer,blocks:[],links:[],used:[],updates:[],target:matrix?'grid':'walk'};
         if(kind==='polish'||kind==='mixed')work.blocks=[{id:'edit',type:'p',text:kind==='mixed'?'日落后，留一点时间听海。':'等最后一线光落入海里'}];
         else if(matrix)work.blocks=[{id:'new-grid',type:'matrix',text:'四种版式的检查范围',
           cells:[['版式','重点组件','保留内容','检查组合'],['工作汇报','关键数字','数值和单位','23'],['项目报告','任务清单','勾选状态','23'],['研究报告','对比表','来源和表头','23'],['旅行攻略','时间轴','实景和时刻','23']]}];
         else work.changes=[{index:1,text:'11:30'}];
         return {mode,noteId,revision,requestId,sourceIds:[noteId+'@'+revision],stats:[],at:new Date().toISOString(),raw:answer,shape,work};
       }
     };
   },{key,kind,photos});
   await page.evaluate(()=>document.fonts.ready);
 }
 try{
   await page.goto(url);
   await button('帮你记',page).first().waitFor({timeout:45000});
   if(kind==='exports'){
     const editions=await page.evaluate(async photos=>{
       const {newBlock:b}=await import('/src/data/workNote.ts');
       const {paperText,stampPaper}=await import('/src/data/workPaper.ts');
       const {templates,templateIds}=await import('/src/data/sentenceTemplates.ts');
       const {sentenceFields,readableCard,composedFields}=await import('/src/data/sentenceCards.ts');
       const {cardParts}=await import('/src/data/agentCard.ts');
       const {exportStudio}=await import('/src/data/studioExport.ts');
       const time=new Date().toISOString();
       const card=f=>b('card',readableCard(f),{card:f});
       const day=sentenceFields('上午 09:00 兼六园，中午 11:30 金泽城，下午 14:00 金泽21世纪美术馆','day');
       day.media={pictures:photos.map(p=>p.pic)};
       const all=templateIds.filter(id=>id!=='day').map(id=>card(sentenceFields(templates[id].example,id)));
       const lines={
         flight:[['NH12','航空','东京','小松','09:00','10:00']],numbers:[['现场','3','处'],['待整理','1','处']],
         matrix:[['兼六园','庭院'],['金泽城','石墙']],columns:[['近景','石墙纹理'],['远景','瓦顶轮廓']],
         timeline:[['09:00','水面和树影'],['11:30','石川门']],checklist:[['核对照片'],['整理文字']],
         route:[['起点','兼六园'],['终点','金泽城']],quote:[['一次只看一种材料。']],paragraph:[['近看石墙，退后再看屋檐。']]
       };
       const custom=composedFields('沿途观察',{v:1,label:'采风手记',title:'随行记录',summary:'近看与远看',provider:'',
         parts:cardParts.map(kind=>({kind,title:'',columns:kind==='matrix'?['地点','主题']:[],rows:lines[kind]})),
         references:[{title:photos[1].pic.subject,url:photos[1].pic.page}]});
       custom.checks='10';
       const blocks=[b('p','从**兼六园**出发，过石川桥到金泽城。午后，留一段完整的时间给美术馆。'),
         b('h','从庭院到城墙',{level:2}),card(day),
         b('p','> 在石川桥上回望，留意水面上的倒影。'),b('p','- [x] 收好相机和笔记本'),b('p','在地图上==标记机位==。'),
         b('h','拍摄和整理',{level:2}),card(custom),
         b('photo','金泽城',{images:[{photo:photos[1].pic,caption:'从石川桥看金泽城',frame:'wide',title:'金泽城'}]}),
         b('matrix','摄影记录',{cells:[['地点','镜头数'],['兼六园','3'],['金泽城','6']],chart:{kind:'bar',source:'',caption:'拍摄数量',unit:'个'}}),
         b('h','随行资料',{level:2}),...all];
       const images=new Map(photos.map(p=>[p.pic.url,p.data]));
       return Object.entries({travel:'金泽一日漫游',briefing:'金泽采风工作汇报',management:'金泽拍摄项目报告',study:'石墙与庭院的观察记录'}).map(([mode,title])=>{
         const studio={kind:mode==='travel'?'travel':'note',manual:true,seed:title,work:{refs:[]},turns:[],favorites:[],clips:[]};
         const note={title,id:'export-'+mode,revision:7,body:paperText(blocks),studio,attachments:[],expansions:[],history:[],createdAt:time,updatedAt:time};
         stampPaper(studio.work,{blocks,title,adopted:{},edition:mode==='travel'?undefined:{kind:mode,turn:'export'}},7);
         return {mode,html:exportStudio(note,'html',images)};
       });
     },photos);
     await page.goto('about:blank');
     for(const {mode,html} of editions){
       if(out)await writeFile(join(out,'检查-'+mode+'.html'),html);
       await page.setContent(html);
       for(const width of [1170,390]){
         await page.setViewportSize({width,height:940});
         await page.evaluate(()=>document.fonts.ready);
         const result=await page.evaluate(()=>{
           const all=s=>[...document.querySelectorAll(s)],cards=all('.note-card[data-template]'),images=all('img');
           const rect=s=>document.querySelector(s).getBoundingClientRect();
           const below=(s,t)=>rect(s).top>=rect(t).bottom-1;
           return {width:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
             creditGap:all('.card-credit').length?rect('.card-credit').top-rect('.cover h1').bottom:null,
             stacked:below('figure.story figcaption','figure.story img')&&below('figure.chart .plot','figure.chart header')&&below('figure.chart figcaption','figure.chart .plot'),
             clipping:cards.filter(c=>c.scrollWidth-c.clientWidth>2).map(c=>c.dataset.template),
             templates:new Set(cards.map(c=>c.dataset.template)).size,parts:all('[data-part]').length,
             missing:images.filter(i=>!i.naturalWidth||!i.src.startsWith('data:image/')).map(i=>i.alt),
             images:images.length,controls:all('button,script,textarea,input,[contenteditable]').length,
             album:all('.np-album img').length,marks:all('mark').length,chart:all('figure.chart svg').length,
             frame:all('figure[data-photo-frame=wide]').length,
             plain:cards.filter(c=>!c.querySelector('.np-head svg')||getComputedStyle(c).borderRadius==='0px').length};
         });
         console.log(mode,width,JSON.stringify(result));
         if(out)await shot('出稿-'+mode+'-'+width);
         assert.ok(result.overflow<=1);
         assert.deepEqual(result.clipping,[]);
         assert.ok(result.stacked,'Figure titles, images and captions must occupy separate rows');
         if(mode==='travel')assert.ok(result.creditGap>=4,'Cover credit must not overlap the title');
         assert.equal(result.templates,24);assert.equal(result.parts,9);
         assert.equal(result.controls,0);assert.equal(result.plain,0);
         assert.equal(result.album,3);assert.deepEqual(result.missing,[]);
         assert.equal(result.chart,1);assert.equal(result.frame,1);assert.equal(result.marks,1);
       }
     }
     assert.deepEqual(errors,[]);console.log('exports passed');return;
   }
   await page.evaluate(async({key,title,photos,kind})=>{
     const {newBlock:b}=await import('/src/data/workNote.ts');
     const {paperText,stampPaper}=await import('/src/data/workPaper.ts');
     const {sentenceFields,readableCard}=await import('/src/data/sentenceCards.ts');
     const at=new Date().toISOString(),f=sentenceFields('上午 09:00 兼六园，中午 11:00 金泽城，下午 14:00 金泽21世纪美术馆','day');
     f.media={pictures:photos.map(row=>row.pic)};
     const blocks=['text','polish','dock','phone','legacy','mixed','ime'].includes(kind)?[b('p','日落和电影之间，留**十分钟**给海浪。',{id:'line'}),
       b('p','这次不放暖场音乐。等海面最后一线光消失，再让片名慢慢亮起来。',{id:'intro'}),
       b('h','现场安排',{id:'head',level:2}),b('matrix','场次安排',{id:'screen',cells:[['时间','事项','负责人'],['18:30','在木栈道旁试音','小夏'],['19:20','放映第一部短片','阿禾']]}),
       b('p','带两卷防水胶带',{id:'check'}),b('p','会合前再确认[场地地图](https://www.kanazawa-kankoukyoukai.or.jp/)的入口。',{id:'link'})]:
       kind==='table'?[b('p','每种版式都要检查 23 种卡片。这里记录每类检查需要保留哪些内容。',{id:'line'}),
       b('h','组件与版式',{level:2}),b('matrix','四种版式的检查范围',{id:'grid',cells:[
        ['版式','重点组件','保留内容','核对次数'],['工作汇报','关键数字','数值和单位','23'],['项目报告','任务清单','勾选状态','23'],['研究报告','对比表','来源和表头','23'],['旅行攻略','时间轴','实景和时刻','23']]})]:
       [b('p','清晨先去兼六园，过石川桥到金泽城。午后把时间留给美术馆。',{id:'line'}),
        b('card',readableCard(f),{id:'walk',card:f}),b('h','沿途手记',{level:2}),b('p','从石川门回望，能看见护城河两侧的树影。',{id:'memo'})];
     if(kind==='objects')blocks.splice(0,blocks.length,
       b('p','从兼六园出发，穿过石川桥，可以沿着白色石墙走到金泽城。',{id:'line'}),
       b('photo','金泽城',{id:'photo',images:[{title:'金泽城',caption:'金泽城的白墙和深色瓦顶',photo:photos[1].pic}]}),
       b('matrix','拍摄安排',{id:'grid',cells:[['时间','地点','拍摄重点'],['09:00','兼六园','水面和树影'],['11:00','金泽城','石墙和瓦顶']],
        sources:[{title:'金泽城',url:photos[1].pic.page,row:2}]}),
       b('checklist','出发前',{id:'todo',items:['备好偏振镜','检查存储卡'],ticks:[true,false]}));
     if(kind==='legacy')blocks.splice(1,blocks.length-1,
       b('p','| 时间 | 事项 | 负责人 |\n| :--- | :---: | ---: |\n| 18:30 | **试音** | 小夏 |\n| 19:20 | 放映 \\| 短片 | 阿禾 |',{id:'archive'}),
       b('p','* [X] 收好**话筒**\n- [ ] 核对节目单',{id:'tasks'}));
     if(kind==='dock')[
       '准备工作','在沙滩和栈道的交界处留出一条通道，带孩子的家庭可以从这里到达座位。','先把银幕的下边固定好。临海的一侧多加一道配重。','音响离海面远一点，别盖过风声。','字幕检查','第一排和最后一排各坐一个人，确认最下面一行字幕没有被遮住。','灯光转暗前，把场地图发给负责引导的伙伴。','观众入场','把柔光灯挂在入口。远处的人应该先看到灯，再看到银幕。','片单和手写的注意事项放在一起。','只留一支手持话筒，方便导演走到观众中间。','开场前五分钟','从最后一排看一遍画面。','主持人把片名读完，暂停片刻，再请放映师开始。','放映时','让风声从两段影片之间穿过。映后谈也留在沙滩上。','散场以后','最后一张片尾字幕消失，先点亮走道的灯。','志愿者分组收拾座椅和银幕，确认器材已装回防潮箱。','小夏在入口清点回收的耳机，阿禾沿着栈道走一遍，找找有没有遗失物。','把今晚的声音留下','留下一段只有海浪和脚步声的录音，和观众写下的便笺放在同一个文件夹里。','如果还有人想聊，就留两张椅子。','回到放映室','核对存储卡编号，备份好现场照片和录音。','整理映后谈里提到的短片，写进下一封观众来信。','给下一次放映','把观众对片长、字幕和音量的反馈分别记下来。','下一场，把银幕朝栈道再转一点。'
     ].forEach((text,i)=>blocks.push(b([0,4,7,11,14,16,20,23,26].includes(i)?'h':'p',text,{id:'writing-'+i,level:2})));
     const studio={kind:'note',manual:true,fromExisting:true,seed:title,work:{refs:[]},turns:[],clips:[],favorites:[]};
     const note={id:'note-'+kind,title,body:paperText(blocks),revision:2,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],studio};
     stampPaper(studio.work,{blocks,title,adopted:{}},note.revision);
     const notes=[note];
     // A day card in a writing note can mention the same destination and
     // time as a saved itinerary. Only the explicit note ID may change.
     if(kind==='day'){
       const {newTripItem,emptyTripPlan}=await import('/src/data/tripPlan.ts');
       const plan=emptyTripPlan('金泽旅行规划');
       plan.revision=7;
       plan.schedule={dayCount:1,startDate:'2031-04-11',automaticIds:[],heldIdeaIds:[]};
       plan.ideas.push(newTripItem('兼六园'));
       plan.days[0].items.push({...newTripItem('金泽城'),body:'石川门集合',travelerNote:'带上预约凭证',
         confirmedBooking:true,timeLocked:true,userEdited:true,visitTime:{start:'11:00',minutes:60},
         place:{label:'金泽城',lat:36.564,lon:136.66},images:[{name:'金泽城',url:photos[1].pic.url}]});
       notes.push({...note,id:'protected-travel',title:plan.title,body:'已确认的金泽行程',projectTripPlan:plan,
         studio:{kind:'travel',manual:true,seed:plan.title,turns:[],clips:[],favorites:[],work:{refs:[]}}});
     }
     localStorage.setItem(key,JSON.stringify({schema:1,notes,decisions:[]}));
     if(kind==='day'){
       const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
       localStorage.setItem(key,JSON.stringify(await readKnowledge()));
     }
   },{key,title,photos,kind});
   await open();
   const before=await read(),left=await snapshot(),line=paper.locator('#bline .paperText');
   const itinerary=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.id==='protected-travel'),key);
   const planned=kind==='day'?await itinerary():undefined;
   if(kind==='day'){
     const stop=planned.projectTripPlan.days[0].items[0];
     assert.ok(stop.confirmedBooking&&stop.timeLocked);
     assert.equal(stop.travelerNote,'带上预约凭证');
     assert.equal(stop.visitTime.start,'11:00');
     assert.equal(stop.place.label,'金泽城');
     assert.equal(stop.images.length,1);
     assert.equal(planned.projectTripPlan.ideas[0].title,'兼六园');
     const stale=await page.evaluate(async trip=>{
       const {saveWriting}=await import('/src/data/workStore.ts');
       const {readPaper}=await import('/src/data/workPaper.ts');
       const {exportStudio}=await import('/src/data/studioExport.ts');
       const snapshot=JSON.stringify(trip);
       exportStudio(trip,'html');
       if(JSON.stringify(trip)!==snapshot)throw Error('Export changed the itinerary');
       const old={...trip,studio:{...trip.studio,kind:'note',work:{refs:[]}}};
       try{await saveWriting(old,{...readPaper(old),title:'过期的标题'},'old-view');return ''}
       catch(e){return e.message}
     },planned);
     assert.match(stale,/笔记类型已变化/);
     assert.deepEqual(await itinerary(),planned);
   }
   if(kind==='legacy'){
     const grid=paper.locator('#barchive'),task=paper.locator('#btasks');
     assert.equal(await grid.locator('table strong').innerText(),'试音');
     assert.equal(await task.locator('.checklist strong').innerText(),'话筒');
     assert.equal(await grid.locator('tbody tr').nth(1).locator('td').nth(1).innerText(),'放映 | 短片');
     await grid.getByRole('textbox',{name:'第1行 事项',exact:true}).fill('试音和灯光');
     await waitBody('**试音和灯光**');
     await button('在下方插入行').click();
     await page.keyboard.insertText('检票');await waitBody('检票');
     assert.equal(await grid.locator('tbody tr').count(),3);
     await button('在右侧插入列').click();
     await waitBody('新维度');
     const wide=await read();
     assert.match(wide.body,/\| :--- \| :---: \| --- \| ---: \|/);
     await button('调整行列').click();await button('删除当前列').click();
     await grid.locator('th').nth(3).waitFor({state:'detached'});
     await button('核对节目单').click();await waitBody('- [x] 核对节目单');
     const second=task.getByRole('textbox',{name:'待办2'});
     await second.click();await page.keyboard.press('Enter');await page.keyboard.insertText('收起灯架');
     await waitBody('- [ ] 收起灯架');
     const saved=await read();
     assert.match(saved.body,/\* \[X\] 收好\*\*话筒\*\*/);
     assert.match(saved.body,/放映 \\\| 短片/);
     assert.ok(!saved.body.includes('quandeck'));
     await open();
     assert.equal(await button('核对节目单',task).getAttribute('aria-pressed'),'true');
     assert.equal(await grid.locator('table strong').innerText(),'试音和灯光');
     assert.equal(await task.getByRole('textbox',{name:'待办3'}).innerText(),'收起灯架');
     assert.deepEqual(await snapshot(),left);
   }else if(kind==='phone'){
     await page.setViewportSize({width:390,height:844});
     await line.waitFor();
     await select(line,'十分钟');
     await button('高亮').waitFor();
     const bar=paper.locator('.selectionActions');
     const layout=await bar.evaluate(el=>({width:el.clientWidth,extra:el.scrollWidth-el.clientWidth,top:el.getBoundingClientRect().top,
       left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,window:innerWidth}));
     console.log('phone',layout);
     assert.ok(layout.left>=0&&layout.right<=layout.window+1);
     assert.equal(layout.extra,0);
     await shot('窄屏排版',paper);
     await button('更多选段操作').click();await button('发送选段到项目').waitFor();
     await button('返回排版').click();
     await button('高亮').click();await waitBody('**==十分钟==**');
     await select(line,'日落');await button('固定排版栏').click();await paper.locator('.paperDock .paperFormat').waitFor();
     await page.keyboard.press('Escape');assert.equal(await bar.count(),0);
   }else if(kind==='mixed'){
     await line.evaluate(el=>{
       el.focus();getSelection().selectAllChildren(el);
       el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
     });
     await button('润色选段').click();
     const review=paper.locator('#bline .paperRevision');
     await review.waitFor();
     assert.equal((await read()).body,before.body);
     await button('对照原句').hover();assert.equal(await review.locator('.suggestedText').innerText(),'日落和电影之间，留十分钟给海浪。');
     assert.equal(await review.locator('.suggestedText strong').innerText(),'十分钟');
     await button('采用').click();await waitBody('日落后，留一点时间听海。');
     await button('撤销',paper.locator('#bline')).click();await waitBody('**十分钟**');
     assert.equal((await read()).body,before.body);
     await line.evaluate(el=>{
       el.focus();
       getSelection().setBaseAndExtent(el.firstChild,el.firstChild.length-1,el.lastChild,el.lastChild.length-1);
       el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
     });
     assert.equal(await page.evaluate(()=>getSelection().toString()),'留十分钟给海浪');
     await button('润色选段').click();await review.waitFor();
     const input=review.getByRole('textbox',{name:'建议文字'});
     await input.fill('听一会儿海浪');
     await button('对照原句').hover();
     assert.equal(await review.locator('.suggestedText strong').innerText(),'十分钟');
     await page.mouse.move(8,8);
     assert.equal(await input.innerText(),'听一会儿海浪');
     await button('采用').click();await waitBody('日落和电影之间，听一会儿海浪。');
     assert.equal((await read()).body,before.body.replace('留**十分钟**给海浪','听一会儿海浪'));
   }else if(kind==='ime'){
     await select(line,'十分钟',1);
     const ime=await context.newCDPSession(page);
     try{
       await ime.send('Input.imeSetComposition',{text:'wu',selectionStart:2,selectionEnd:2});
       await page.waitForTimeout(470);
       assert.equal((await read()).body,before.body);
       await ime.send('Input.insertText',{text:'五'});
     }finally{await ime.detach()}
     await waitBody('留**十五分钟**给海浪');
     assert.equal(await line.locator('strong').innerText(),'十五分钟');
     await open();assert.equal(await line.locator('strong').innerText(),'十五分钟');
     assert.deepEqual(await snapshot(),left);
   }else if(kind==='objects'){
     const picture=button('图片工具 · 金泽城');
     const cells=paper.locator('#bgrid tbody tr'),tools=paper.getByRole('toolbar',{name:'表格工具'});
     const frame=paper.locator('.workMedia figure');
     await page.waitForFunction(()=>document.querySelector('.workMedia figure img')?.naturalWidth>0);
     assert.equal(await paper.locator('.photoTools,.matrixTools').count(),0);
     await picture.click();await button('横幅').click();await waitBody('"frame":"wide"');
     const r=await frame.boundingBox();
     assert.ok(Math.abs(r.width/r.height-2.1)<.02,JSON.stringify(r));
     await shot('图片工具',paper);
     await button('图注').click();
     const caption=paper.getByRole('textbox',{name:'图片说明 · 金泽城'});
     assert.ok(await caption.evaluate(el=>el===document.activeElement));
     await caption.fill('金泽城的白墙与瓦顶');await waitBody('金泽城的白墙与瓦顶');
     const cell=paper.getByRole('textbox',{name:'第1行 地点',exact:true});
     await cell.click();await tools.waitFor();
     assert.equal(await paper.locator('.photoTools').count(),0);
     await shot('表格工具',paper);
     await button('在下方插入行').click();
     assert.equal(await cells.count(),3);
     await page.keyboard.insertText('石川桥');await waitBody('石川桥",""]');
     const b=await page.evaluate(async key=>(await import('/src/data/workPaper.ts')).readPaper(JSON.parse(localStorage.getItem(key)).notes[0]).blocks[2],key);
     assert.equal(b.sources[0].row,3);
     await button('在右侧插入列').click();await page.keyboard.insertText('备注');
     await waitBody('备注');assert.equal(await paper.locator('thead th').count(),4);
     await button('调整行列').click();await button('删除当前列').click();
     await paper.locator('thead th').nth(3).waitFor({state:'detached'});
     await page.keyboard.press('Escape');await tools.waitFor({state:'hidden'});
     await button('检查存储卡').click();await waitBody('"checks":"11"');
     const todo=paper.getByRole('textbox',{name:'待办2',exact:true});
     await todo.click();await page.keyboard.press('Enter');
     await page.keyboard.insertText('带一块备用电池');await waitBody('带一块备用电池');
     assert.equal(await todo.innerText(),'检查存储卡');
     assert.equal(await paper.getByRole('textbox',{name:'待办3',exact:true}).innerText(),'带一块备用电池');
     await line.click();
     assert.equal(await paper.locator('.photoTools,.matrixTools,.qds-format-pane').count(),0);
     assert.deepEqual(await snapshot(),left);
     await open();
     assert.equal(await caption.innerText(),'金泽城的白墙与瓦顶');
     assert.equal(await paper.locator('.workMedia').getAttribute('data-photo-frame'),'wide');
     assert.equal(await button('检查存储卡').getAttribute('aria-pressed'),'true');
     assert.equal(await paper.getByRole('textbox',{name:'待办3',exact:true}).innerText(),'带一块备用电池');
     assert.equal(await cells.count(),3);
     assert.equal(await page.evaluate(()=>window.calls.length),0);
   }else if(kind==='polish'){
     const root=paper.locator('#bintro'),phrase='等海面最后一线光消失',better='等最后一线光落入海里';
     await select(root.locator('.paperText'),phrase);
     await button('润色选段').click();
     const review=root.locator('.paperRevision'),suggestion=review.getByRole('textbox',{name:'建议文字'});
     await suggestion.waitFor();
     assert.equal(await suggestion.innerText(),better);
     assert.equal((await read()).body,before.body);
     assert.equal(await page.locator('.draft,.qds-format-pane').count(),0);
     await shot('原句润色',paper);
     await button('对照原句').hover();
     assert.equal(await review.locator('.suggestedText').innerText(),phrase);
     await page.mouse.move(5,5);
     assert.equal(await suggestion.innerText(),better);
     await button('保留原文').click();await review.waitFor({state:'hidden'});
     assert.equal((await read()).body,before.body);
     await page.locator('.assistant button.artifact').last().click();
     await suggestion.waitFor();await suggestion.fill('等余晖落进海里');
     await button('采用').click();await waitBody('等余晖落进海里');
     const saved=await read();
     assert.equal(saved.body,before.body.replace(phrase,'等余晖落进海里'));
     const discussion=button('这段的讨论 1 条');
     await discussion.waitFor();assert.equal(await discussion.getAttribute('aria-expanded'),'false');
     await discussion.click();await root.locator('.threadPanel').waitFor();
     assert.match(await root.locator('.threadPanel').innerText(),/删去重复/);
     await shot('段旁讨论',paper);
     await discussion.click();assert.equal(await root.locator('.threadPanel').count(),0);
     assert.deepEqual(await snapshot(),left);
     const html=await page.evaluate(async k=>(await import('/src/data/studioExport.ts')).exportStudio(JSON.parse(localStorage.getItem(k)).notes[0],'html'),key);
     assert.doesNotMatch(html,/删去重复|等海面最后一线光消失|润色选段/);
     assert.match(html,/等余晖落进海里/);
     await button('撤销',root).click();await waitBody(phrase);
     assert.equal((await read()).body,before.body);
     assert.equal(await discussion.count(),0);
     await button('重做上一步').click();await waitBody('等余晖落进海里');
     await open();await discussion.click();
     await paper.locator('#bintro .threadPanel').waitFor();
   }else if(kind==='dock'){
     const grip=button('固定排版栏'),dock=paper.locator('.paperDock .paperFormat');
     await select(line,'海浪');await grip.waitFor();
     const rect=await grip.boundingBox(),view=await paper.locator('.pageScroll').boundingBox();
     await page.mouse.move(rect.x+7,rect.y+8);await page.mouse.down();
     await page.mouse.move(view.x+view.width/2,view.y+20,{steps:14});
     await paper.locator('.paperDock[data-drag=ready]').waitFor();
     await page.mouse.up();await dock.waitFor();
     assert.equal(await page.evaluate(()=>getSelection().toString()),'海浪');
     await button('高亮').click();await waitBody('==海浪==');
     const position=await dock.boundingBox();
     const para=paper.locator('#bwriting-18 .paperText');
     await para.evaluate(e=>e.scrollIntoView({block:'center'}));
     await select(para,'座椅和银幕');
     await button('加粗').hover();await paper.locator('#bwriting-18 .paperTrial [data-ink~="strong"]').waitFor();
     assert.equal((await dock.boundingBox()).y,position.y);
     await button('加粗').click();await waitBody('**座椅和银幕**');
     await shot('固定排版栏',paper);
     await page.keyboard.press('Escape');
     assert.equal(await paper.locator('.selectionActions').count(),0);
     assert.equal((await read()).body.split('**座椅和银幕**').length,2);
     await select(para,'志愿者');await grip.click();await dock.waitFor();
     await button('收起固定排版栏').click();await dock.waitFor({state:'hidden'});
     assert.deepEqual(await snapshot(),left);
   }else if(kind==='text'){
     assert.equal(await line.textContent(),'日落和电影之间，留十分钟给海浪。');
     await select(line,'十分钟',1);
     await page.keyboard.insertText('五');
     await waitBody('留**十五分钟**给海浪');
     assert.equal(await line.locator('strong').textContent(),'十五分钟');
     assert.equal(await page.locator('.qds-format-pane').count(),0);
     await page.keyboard.press('Control+z');await waitBody('留**十分钟**给海浪');
     await page.keyboard.press('Control+Shift+z');await waitBody('留**十五分钟**给海浪');
     const saved=await read();
     await page.getByText('已重做 · 编辑段落',{exact:true}).waitFor({state:'hidden'});
     await select(line,'十五分钟');
     await button('高亮').hover();
     await paper.locator('.paperTrial [data-ink~="mark"]').waitFor();
     await shot('排版试排',paper);
     await button('引用').hover();await paper.locator('.paperTrial[data-line=quote]').waitFor();
     await page.mouse.move(8,8);await page.keyboard.press('Escape');
     assert.equal(await paper.locator('.paperTrial').count(),0);
     assert.equal(await page.evaluate(()=>getSelection().toString()),'十五分钟');
     assert.deepEqual(await read(),saved);
     await select(line,'十五分钟');await button('高亮').click();
     await line.locator('mark').waitFor();await waitBody('**==十五分钟==**');
     const intro=paper.locator('#bintro .paperText');
     await select(intro,'暖场音乐');await page.keyboard.press('Control+i');await waitBody('*暖场音乐*');
     await select(intro,'等海面',1);
     await button('排版与插入').click();await button('小标题').waitFor();
     await shot('就地排版',paper);await button('引用').click();await waitBody('> 这次不放');
     const check=paper.locator('#bcheck > .paperText');
     await select(check,'两卷');await button('待办').click();
     await paper.getByRole('checkbox',{name:'勾选待办 带两卷防水胶带'}).check();
     await waitBody('- [x] 带两卷防水胶带');
     const link=paper.locator('#blink > .paperText');
     await select(link,'场地地图',2);await page.keyboard.insertText('入口');
     await waitBody('[场地入口地图](https://www.kanazawa-kankoukyoukai.or.jp/)');
     await link.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})));
     assert.equal(await paper.locator('.paragraph').count(),6);
     const first=paper.getByRole('textbox',{name:'第1行 时间',exact:true});
     await first.click();await page.keyboard.press('Tab');
     assert.ok(await paper.getByRole('textbox',{name:'第1行 事项'}).evaluate(el=>el===document.activeElement));
     await page.keyboard.press('Shift+Tab');await first.fill('18:40');
     await waitBody('18:40');
     assert.deepEqual(await snapshot(),left);
     assert.equal(await page.evaluate(()=>window.calls.length),0);
     await open();assert.equal(await line.locator('mark').textContent(),'十五分钟');
     assert.equal(await first.innerText(),'18:40');
     assert.ok(await paper.getByRole('checkbox',{name:'勾选待办 带两卷防水胶带'}).isChecked());
     assert.equal(await paper.locator('#bintro em').innerText(),'暖场音乐');
     assert.equal(await paper.locator('#blink a').innerText(),'场地入口地图');
   }else{
     const grid=kind==='table';
     if(!grid)await page.waitForFunction(()=>[...document.querySelectorAll('.qac-album img')].filter(x=>x.naturalWidth>0).length===3);
     await field.fill(grid?'最后一列的列名再准确一点。':'金泽城往后挪半小时，其他两站不变。');
     await button('发送',page).click();
     const card=page.locator('.assistant button.artifact').last();
     await card.waitFor();
     const hold=button(grid?'保留原名':'保留原时间');
     if(!await hold.isVisible())await card.click();
     await hold.waitFor();
     const preview=paper.locator('[data-field-target=pending]');
     await preview.waitFor();assert.equal(await preview.count(),1);
     assert.equal((await read()).body,before.body);
     const leftPending=await snapshot();
     assert.equal(await page.locator('.assistant .demoNote').innerText(),'确认前不会改动正文');
     const calls=await page.evaluate(()=>window.calls);
     assert.ok(calls.some(c=>c.context?.includes(grid?'核对次数':'金泽城 · 到达时间')));
     await hold.click();await hold.waitFor({state:'hidden'});
     assert.equal((await read()).body,before.body);
     const leftAfter=await snapshot();
     assert.deepEqual(leftAfter,left);
     await card.click();await preview.waitFor();
     assert.deepEqual(await snapshot(),leftPending);
     if(kind!=='stale')await shot(grid?'表头建议':'行程建议');
     if(kind==='stale'){
       await line.fill('我刚写下的新内容，保留原来的到达时间。');
       await paper.locator('.expiredField').waitFor();
       assert.equal(await button('采用').count(),0);
       await waitBody('我刚写下的新内容');
       await button('保留原文').click();
       assert.ok((await read()).body.includes('11:00'));
       await card.click();await paper.locator('.expiredField').waitFor();
     }else{
       await button('采用').click();
       const undo=paper.locator('.fieldActions').getByRole('button',{name:'撤销',exact:true});
       await undo.waitFor();await waitBody(grid?'检查组合':'11:30');
       const saved=await read();
       assert.equal(saved.revision,before.revision+1);
       if(planned)assert.deepEqual(await itinerary(),planned);
       if(grid)assert.equal(saved.body.split('检查组合').length-1,1);
       else assert.ok(!saved.body.includes('11:00'));
       await shot(grid?'表头已采用':'行程已采用',paper);
       await undo.click();
       await page.waitForFunction(({key,body})=>JSON.parse(localStorage.getItem(key)).notes[0].body===body,{key,body:before.body});
       assert.deepEqual(await snapshot(),leftAfter);
       assert.equal(await page.locator('.qds-format-pane').count(),0);
       if(planned){
         assert.deepEqual(await itinerary(),planned);
         await open();
         assert.deepEqual(await itinerary(),planned);
         console.log('Protected itinerary unchanged after stale save, export, day card acceptance, undo and reopen');
       }
     }
   }
   assert.deepEqual(errors,[]);
   console.log(kind,'passed');
 }catch(e){
   console.error(kind,await page.evaluate(()=>[window.calls?.map(c=>[c.action,c.interpret?.scope,c.context?.includes('到达时间')]),document.querySelector('.assistant')?.innerText.slice(-500),document.querySelector('.paperArea')?.innerText.slice(-380)]).catch(()=>null));
   await shot('failed-'+kind);throw e;
 }finally{await context.close()}
}
try{if(out)await mkdir(out,{recursive:true});for(const kind of (process.env.QUANDECK_CASES||'text,dock,polish,mixed,ime,objects,legacy,phone,day,table,stale,exports').split(','))await run(kind)}finally{await browser.close()}
