import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const shots=process.env.QUANDECK_RESEARCH_SHOTS;
const title='港湾书店的夜间客流';
const topic='请把港湾书店的夜间客流整理成研究报告';
const comment='分别比较工作日和周末，注明统计口径。';
async function run(newContext,kind){
 const context=await newContext({viewport:{width:1440,height:940},locale:'zh-CN',reducedMotion:'reduce'});
 const page=await context.newPage(),errors=[];
 const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+kind+'-'+name+'.png'})};
 const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
 const tab=(name)=>page.getByRole('tab',{name,exact:true});
 const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
 const saveExample=async reader=>{
   const html=await page.evaluate(async key=>{
     const {exportStudio}=await import('/src/data/studioExport.ts');
     const note=JSON.parse(localStorage.getItem(key)).notes[0];
     const paper=note.studio?.kind==='travel'?(await import('/ui/workbench/studio/fieldPaper.ts')).fieldPaper:undefined;
     return exportStudio(note,'html',new Map(),undefined,undefined,paper);
   },key);
   assert.doesNotMatch(html,/<(?:script|iframe|object|embed)\b|模拟临时中断|按批注修改提纲/);
   assert.equal(await reader.locator('body').getAttribute('class'),kind==='travel'?'journal':kind);
   const offline=await newContext({offline:true,viewport:{width:375,height:810}});
   try{
     const doc=await offline.newPage();
     const resources=[];
     doc.on('request',r=>resources.push(r.url()));
     await doc.setContent(html);
     assert.deepEqual(resources,[]);
     assert.ok(await doc.locator('body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
     assert.ok(await doc.locator('h1').innerText());
     assert.equal(await doc.locator(kind==='travel'?'.field-mist':'svg.plate').count(),1);
     if(kind==='study'){
       assert.equal(await doc.locator('figure.chart svg[data-chart]').count(),3);
       assert.equal(await doc.locator('figure.chart details').count(),3);
       await doc.locator('nav a[href="#ch-2"]').click();
       await doc.locator('section#ch-2:target').waitFor({timeout:3000});
       assert.ok(await doc.locator('.plot').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
     }
   }finally{await offline.close()}
   if(shots){
     await writeFile(shots+'/'+kind+'-example.html',html);
     const clip=await page.locator('.qd-edition-reader iframe').boundingBox();
     await page.screenshot({clip,path:shots+'/'+kind+'-cover.png'});
   }
   return html;
 };
 const navigate=async(reader,id)=>{
   const link=reader.locator('nav a[href="about:srcdoc#'+id+'"]').first();
   await link.click();
   await reader.locator('#'+id).evaluate(el=>new Promise((resolve,reject)=>{
     const start=performance.now();
     function check(){
       const rect=el.getBoundingClientRect();
       if(rect.top>=-2&&rect.top<innerHeight-60)return resolve();
       if(performance.now()-start>3000)return reject(Error('章节未跳转 '+el.id+' '+rect.top));
       requestAnimationFrame(check);
     }
     check();
   }));
 };
 const open=async name=>{
   await btn('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
   await btn(name).click();
 };
 const install=()=>page.evaluate(async({key,shape,title})=>{
   const {parseWorkAnswer}=await import('/src/data/workNote.ts');
   const {checkResearchRequest}=await import('/src/data/researchOutline.ts');
   window.requests=[];
   window.quandeckDesktop={
    readKnowledge:async()=>localStorage.getItem(key),
    compareKnowledge:async(before,after)=>{if(localStorage.getItem(key)!==before)return false;localStorage.setItem(key,after);return true},
    composeStudio:async input=>{
     const {mode,requestId,noteId,revision,work}=input;
     const note=JSON.parse(localStorage.getItem(key)).notes[0];
     checkResearchRequest(note,note.studio.turns.find(t=>t.id===requestId),input);
     window.requests.push(input);
     if(window.rejectOnce){window.rejectOnce=false;throw Error('模拟临时中断')}
     const {studyPhase}=work;
     const revised=studyPhase==='revise';
     const outline={title,focus:'延长营业时间，能否带来更多愿意停留的读者？',sections:[
       {title:'傍晚的客流变化',point:'比较三个时段的到店人数，找出晚间高峰。',evidence:'六月各时段进店记录，剔除重复计数。',visual:'折线图 · 每小时到店人数'},
       {title:revised?'工作日与周末的差异':'一周内的差异',point:revised?'按天计算平均到店人数，避免工作日天数较多带来的偏差。':'比较一周内的夜间到店人数。',evidence:'按日期分组的客流记录。',visual:'柱状图 · 日均客流'},
       {title:'读者为什么留下来',point:'结合访谈和现场观察，核对到店目的和延长营业的关系。',evidence:'匿名问卷与访谈，保留未回答的样本。',visual:'饼图 · 到店目的构成'}
     ]};
     const chart=(kind,title,unit,caption,cells)=>({type:'chart',kind,title,unit,caption,cells,source:'六月店内样本 [1]'});
     const data=studyPhase!=='write'?{answer:revised?'将第二节改为工作日与周末的日均客流对照。':'先看客流变化，再核对晚间到店的原因。',outline,blocks:[{type:'p',text:'提纲阶段不能进入原稿的片段'}]}:{
       title,answer:'晚间高峰在十九点，周末客流更集中。',sources:[{title:'六月客流与读者调查（示例数据）',url:'https://example.org/reading'}],
       blocks:[
        {type:'p',text:'晚间到店人数在十九点达到峰值，周末日均比工作日多 82 人。建议先用两个周末试行延时开放，记录读者的停留时间。[1]'},
        {type:'h',title:'傍晚的客流变化'},
        {type:'p',text:'下班后的两个小时内，读者逐渐聚集在靠窗的长桌旁。二十点以后，进店人数明显回落。'},
        chart('line','晚间分时客流','人','十九点到店人数达到峰值，随后回落。',[['时段','人数'],['16 时',32],['17 时',44],['18 时',56],['19 时',87],['20 时',59],['21 时',24]]),
        {type:'quote',text:'高峰出现在晚饭后。延长开放时间前，还需要看清读者会停留多久。'},
        {type:'h',title:'工作日与周末的差异'},
        {type:'p',text:'以下按营业日折算，节假日单独统计。[1]'},
        chart('bar','每日平均到店人数','人','周末的日均到店人数高于工作日。',[['日期','日均'],['工作日',165],['周末',247],['节假日',315]]),
        {type:'h',title:'读者为什么留下来'},
        {type:'p',text:'匿名问卷只允许选择一个主要目的。'},
        chart('pie','到店的主要目的','%','近半数读者希望找到安静的阅读空间。',[['目的','占比'],['阅读',48],['购书',29],['自习',17],['其他',6]]),
        {type:'illustration',title:'书架与窗边',background:'#e1ebf4',paths:[
          ['M0 276H640V360H0Z','#b1c9d5'],['M65 46H574V276H65Z','#6d95b5'],['M84 62H558V263H84Z','#f9eacd'],
          ['M402 146A44 44 0 1 1 490 146A44 44 0 1 1 402 146Z','#ec885b'],['M84 239L277 125L368 196L472 167L558 208V263H84Z','#498b87'],
          ['M106 86H123V278H106Z M302 52H317V275H302Z','#20456d'],['M45 247H363V265H45Z M73 259H90V337H73Z M318 259H335V337H318Z','#173957'],
          ['M123 220L212 231L290 207V230L212 246L123 239Z','#fefcf5']],text:'概念插画 · 窗边阅读区'},
        {type:'flow',title:'下一步验证',items:['周末试行','记录停留时长','对照客流变化']},
        {type:'checklist',title:'待核对',items:['补充雨天样本','核算延时人力成本']}
       ]};
     return {requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],work:parseWorkAnswer(data,'fixture'),
       shape:{...shape,answer:data.answer},stats:[{provider:'本地示例',requestId}],raw:JSON.stringify(data)};
    }
   };
 },{key,title,shape:readTravelReceipt({})});
 try{
   page.setDefaultTimeout(15000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
   await page.goto(url,{timeout:60000});
   await page.locator('.qds-start.compact').waitFor({timeout:45000});
   if(kind==='travel'){
     const name='海边慢行两日';
     await page.evaluate(async({key,name})=>{
       const {newStudio}=await import('/src/data/studioStore.ts');
       const {newTripDay,newTripItem}=await import('/src/data/tripPlan.ts');
       const at=new Date().toISOString(),body='## 沿着潮汐出发\n\n沿旧港散步，傍晚去灯塔看落日。';
       const day=(name,rows)=>({...newTripDay(name),items:rows.map(([title,body,start])=>({
         ...newTripItem(title),body,visitTime:{start,end:''}
       }))});
       const note={id:'journal',title:name,body,revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
        studio:{...newStudio('海湾',true),trip:{destination:'海湾',days:2,when:'六月'},generated:{title:name,body},fromExisting:true},
        projectTripPlan:{title:name,revision:2,ideas:[],days:[
         day('旧港与海风',[['慢逛渔市','从南边的码头出发，沿着鱼摊和露天咖啡座往北。','09:00'],['海边午餐','在防波堤边的长椅野餐。','12:30'],['灯塔日落','沿旧港往西，在海堤上看天色变暗。','17:00']]),
         day('灯塔步道',[['踏上海岸线','带上水和手绘地图，从码头沿小径上山。','08:30'],['林间观景台','松林尽头能望见整片海湾。','11:00'],['港口书店','带一张明信片回家。','14:00']])
        ]}};
       localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
     },{key,name});
     await page.reload();await open(name);
     const before=await read();
     await tab('旅行手记').click();
     const reader=page.frameLocator('iframe[title="旅行手记阅读版"]');
     await reader.getByRole('heading',{name}).waitFor();
     await reader.getByText('沿旧港散步，傍晚去灯塔看落日。').waitFor();
     await reader.locator('.field-mist').waitFor();
     await reader.getByText('封面插画').waitFor();
     assert.match(await saveExample(reader),/港口书店/);
     await shot('reader');await navigate(reader,'day1');await shot('day');
     assert.equal(await reader.locator('#day1 section').count(),3);
     await tab('正文').click();
     await tab('旅行手记').click();
     assert.equal((await read()).body,before.body);
     assert.deepEqual((await read()).projectTripPlan,before.projectTripPlan);
   }else if(kind==='briefing'||kind==='management'){
     const name=kind==='briefing'?'社区书店的夜读计划':'夜读活动试行安排';
     await page.evaluate(async({key,name,kind})=>{
       const {newStudio}=await import('/src/data/studioStore.ts');
       const {paperText,stampPaper}=await import('/src/data/workPaper.ts');
       const {newBlock:b}=await import('/src/data/workNote.ts');
       const at=new Date().toISOString(),work={refs:[]};
       const report=kind==='briefing';
       const blocks=[b('p',report?'建议在周末试行延时开放。先核对人员安排与夜间需求，再决定是否长期延长营业时间。':'以两周为一个试行周期，记录客流、现场反馈与人力投入。'),
         b('h',report?'需要决定的事':'试行步骤',{level:2}),
         b('p',report?'本次请确认首轮试行的开放时间和人员安排。':'招募志愿者后由店员带队试行，闭店前清点人数和设备。'),
         b(report?'quote':'flow',report?'先用两个周末了解读者的真实需求。':'首轮安排',{items:['确认排班','两个周末试行','汇总意见']}),
         b('h',report?'判断依据':'行动清单',{level:2}),
         b('p',report?'已有访谈提到了夜间阅读的需求，实际到店情况仍需观察。':'试行前逐项确认，每晚交接时记录完成情况。'),
         b('checklist','准备事项',{items:['确认值班人员','准备意见卡','联系志愿者'],ticks:[true,false,false]})];
       stampPaper(work,{edition:{kind,turn:'draft'},title:name,blocks,adopted:{}},1);
       const note={id:'edition',title:name,body:paperText(blocks),revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
         studio:{...newStudio(name,false),manual:true,work}};
       localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
     },{key,name,kind});
     await page.reload();await open(name);await shot('paper');
     await tab('正文').press('End');
     const reader=page.frameLocator('.qd-edition-reader iframe');
     await reader.getByRole('heading',{name}).waitFor();
     assert.match(await saveExample(reader),/准备事项/);await shot('reader');
     assert.equal(await reader.locator(kind==='briefing'?'.quote':'.track').count(),1);
     await navigate(reader,'ch-1');
     await tab('成品').press('Home');
     assert.equal(await tab('正文').getAttribute('aria-selected'),'true');
     if(kind==='management'){
       await btn('插入 · 添加组件').click();
       await page.getByText('插入图表',{exact:true}).click();
       const plot=page.locator('.chartMatrix').first();
       await plot.getByLabel('单位',{exact:true}).fill('份');
       await plot.getByLabel('来源',{exact:true}).fill('现场测试记录');
       for(const [i,label,value] of [[1,'上午',12],[2,'下午',18]]){
         await plot.getByLabel('第'+i+'行 类别',{exact:true}).fill(label);
         await plot.getByLabel('第'+i+'行 数值',{exact:true}).fill(String(value));
       }
       await btn('收起数据',plot).click();
       await tab('成品').click();
       await reader.locator('svg[data-chart="bar"]').waitFor();
       assert.match(await reader.locator('svg[data-chart="bar"] desc').textContent(),/上午 12份，下午 18份/);
       await reader.getByText('来源 · 现场测试记录').waitFor();
     }
   }else{
     await install();
     const field=page.getByLabel('写下想法',{exact:true});
     await field.fill(topic);await field.press('Enter');
     const form=page.getByRole('dialog',{name:'整理成'});
     await form.waitFor();await shot('start');
     await btn('生成研究提纲',form).click();
     await page.locator('.outlineView').waitFor();
     const first=await read(),initial=first.studio.turns[0];
     assert.equal(initial.methodPlan.stage,'outline');assert.equal(initial.work.research.phase,'outline');
     assert.equal(first.body,topic);assert.equal(initial.work.offer,undefined);
     assert.deepEqual(initial.result.work.blocks,[]);
     assert.equal(await tab('提纲').getAttribute('aria-selected'),'true');
     await btn('批注第 2 节').click();
     await page.getByLabel('第 2 节批注').fill(comment);
     await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].studio.turns[0].work.outlineComments?.length===1,key);
     await shot('comments');
     assert.equal(await btn('确认提纲并生成正文').count(),0);
     await tab('正文').click();await tab('提纲').click();
     assert.equal(await page.getByLabel('第 2 节批注').inputValue(),comment);
     await page.reload();await open(first.title);await install();
     await tab('提纲').click();
     assert.equal(await page.getByLabel('第 2 节批注').inputValue(),comment);
     if(kind==='stale'){
       await page.evaluate(()=>{window.rejectOnce=true});
       await btn('按批注修改提纲').click();
       await page.waitForFunction(key=>!!JSON.parse(localStorage.getItem(key)).notes[0].studio.turns[1]?.error,key);
       assert.equal((await read()).body,topic);
       await btn('按批注修改提纲').click();
       await page.locator('.outlineView').getByText('提纲 · 第 2 版').waitFor();
       assert.deepEqual(await page.evaluate(()=>window.requests.map(r=>r.work.studyPhase)),['revise','revise']);
       await tab('正文').click();
       await page.locator('.docName').fill('已改动的研究笔记');
       await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].revision>1,key);
       await tab('提纲').click();await btn('重新生成提纲').waitFor();
       assert.equal(await btn('确认提纲并生成正文').count(),0);
       assert.equal((await read()).studio.turns.length,3);
     }else{
       await btn('按批注修改提纲').click();
       await page.locator('.outlineView').getByText('提纲 · 第 2 版').waitFor();
       const second=await read();
       assert.equal(second.studio.turns[1].work.research.comments[0].text,comment);
       assert.equal(second.studio.turns[1].methodPlan.stage,'outline');assert.equal(second.body,topic);
       assert.equal(second.studio.work.pending,undefined);
       await page.locator('.revisionSummary summary').click();
       await page.locator('.revisionSummary blockquote').filter({hasText:comment}).waitFor();
       await page.locator('.revisionSummary summary').click();
       await shot('revised');
       await btn('确认提纲并生成正文').click();
       await page.getByLabel('原位预览',{exact:true}).waitFor();
       const pending=await read(),written=pending.studio.turns[2];
       assert.equal(written.methodPlan.stage,'draft');
       assert.equal(written.work.research.base,second.studio.turns[1].id);
       assert.equal(pending.body,topic);
       assert.deepEqual(await page.evaluate(()=>window.requests.map(r=>r.work.studyPhase)),['revise','write']);
       assert.match(await page.evaluate(()=>window.requests.at(-1).context),/作者已确认的研究提纲.*工作日与周末的差异/);
       await shot('draft');await btn('采用整篇初稿').click();
       await btn('确认文案并预览').waitFor();
       await page.locator('.bodyContent img[data-chart="line"]').waitFor();
       assert.equal(await page.locator('.bodyContent img[data-chart]').count(),3);
       await page.getByText('已写入正文，可直接修改',{exact:true}).waitFor({state:'hidden'});
       await page.locator('.pageScroll').evaluate(el=>el.scrollTop=0);await shot('paper');
       const chart=page.locator('.chartMatrix').first();
       await btn('饼图',chart).click();
       await chart.locator('img[data-chart="pie"]').waitFor();
       await btn('柱状图',chart).click();
       await chart.locator('img[data-chart="bar"]').waitFor();
       await btn('折线图',chart).click();
       await btn('编辑数据',chart).click();
       await chart.getByLabel('第1行 人数',{exact:true}).fill('34');
       await btn('收起数据',chart).click();
       await tab('成品').click();
       const reader=page.frameLocator('iframe[title="研究报告阅读版"]');
       await reader.getByRole('heading',{name:title}).waitFor();
       assert.equal(await reader.locator('svg[data-chart]').count(),3);
       assert.match(await reader.locator('svg[data-chart="line"] desc').textContent(),/16 时 34人/);
       assert.equal(await reader.locator('svg[aria-label="书架与窗边"]').count(),1);
       assert.equal(await reader.getByText(comment).count(),0);
       const html=await saveExample(reader);
       assert.match(html,/16 时 34人/);assert.ok(!html.includes(comment));
       assert.equal((html.match(/data-chart="/g)||[]).length,3);
       await shot('reader');
       assert.equal(await page.locator('.pageTabs').getAttribute('data-qd-segment-paint'),'fill');
       await navigate(reader,'ch-1');await navigate(reader,'ch-0');
       const summary=reader.getByText('查看数据表',{exact:true}).first();
       await summary.press('Enter');
       assert.equal(await reader.locator('figure.chart').first().locator('tbody tr').first().innerText(),'16 时\t34');
       await summary.press('Enter');
       for(const type of ['line','bar','pie']){
         const figure=reader.locator('svg[data-chart="'+type+'"]');
         await figure.evaluate(el=>el.closest('figure').scrollIntoView({block:'center'}));await shot(type);
         if(shots){
           const clip=await page.locator('.qd-edition-reader iframe').boundingBox();
           await page.screenshot({clip,path:shots+'/figure-'+type+'.png'});
         }
       }
       await page.setViewportSize({width:1050,height:800});
       await reader.locator('h1').evaluate(el=>el.scrollIntoView({block:'center'}));
       await shot('compact');
       const fits=()=>reader.locator('body').evaluate(el=>el.scrollWidth<=el.clientWidth+1);
       assert.ok(await fits());
       await page.setViewportSize({width:810,height:760});
       await reader.locator('svg[data-chart="line"]').scrollIntoViewIfNeeded();
       assert.ok(await fits());
       assert.ok(await reader.locator('figure.chart .plot').evaluateAll(nodes=>nodes.length===3&&nodes.every(el=>el.scrollWidth<=el.clientWidth+1)));
       await shot('narrow');
       await page.setViewportSize({width:1440,height:940});
       await tab('正文').click();await btn('确认文案并预览').click();
       const proof=page.getByRole('dialog',{name:'成品校对'});
       await proof.waitFor();
       const proofFrame=proof.frameLocator('iframe.qd-html-document');
       await proofFrame.locator('h1').waitFor();
       assert.equal(await proofFrame.locator('figure.chart svg[data-chart]').count(),3);
       assert.equal(await proofFrame.locator('svg[aria-label="书架与窗边"]').count(),1);
       assert.equal(await proofFrame.locator('svg.plate').count(),1);
       assert.equal(await proofFrame.locator('.cover time').count(),1);
       await navigate(proofFrame,'ch-1');
       await shot('proof');
       await btn('返回工作笔记',proof).click();
       assert.equal(await tab('成品').getAttribute('aria-selected'),'true');
       await page.reload();await open(title);
       await tab('成品').click();
       await reader.locator('svg[data-chart="pie"]').waitFor();
       assert.match(await reader.locator('svg[data-chart="line"] desc').textContent(),/16 时 34人/);
       const saved=await read();
       assert.equal(saved.studio.work.edition.kind,'study');
       assert.ok(saved.studio.work.production.approval);
       assert.equal(saved.studio.turns.length,3);
     }
   }
   assert.deepEqual(errors,[]);
   console.log('Passed',kind);
 }catch(error){
   console.error(errors,await page.locator('body').innerText().then(s=>s.slice(-1100)).catch(()=>''));await shot('error');throw error;
 }finally{await context.close()}
}
await withIsolatedContexts(async newContext=>{
  for(const name of ['study','stale','travel','briefing','management'])await run(newContext,name)
});
