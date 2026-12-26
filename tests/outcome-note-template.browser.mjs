import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
  const page=await browser.newPage({viewport:{width:1440,height:920}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  await page.goto(origin,{timeout:60000});
  await page.evaluate(async()=>{
    const {LOCAL_PROJECTS_KEY,createEmptySnapshot,freshLibrary}=await import('/src/data/projectStorage.ts');
    if(window.quandeckDesktop || localStorage.getItem(LOCAL_PROJECTS_KEY))throw Error('Requires an isolated browser profile');
    const snapshot=createEmptySnapshot({id:'edition-reader',name:'成果版式核验',outcomeNoteTemplate:'research'});
    const editions=[
      {id:'original',title:'旧版章节',body:'最初的图文笔记。'},
      {id:'report',title:'调研章节',body:'## 调研结论\n\n从观察记录归纳。',outcomeNoteTemplate:'research'},
      {id:'brief',title:'汇报章节',body:'<!DOCTYPE html><html><body><h1>季度观察</h1></body></html>',outcomeNoteTemplate:'briefing'},
    ];
    const versions=editions.map((row,i)=>({
      id:row.id,title:row.title,at:'2026-12-01T10:00:00Z',bundleId:'bundle',version:i+1,
      revisionId:row.id,reviewNote:'验收通过',hash:row.id,sourcePins:[],outcomeNoteTemplate:row.outcomeNoteTemplate,
      sections:[{id:'body',title:row.title,body:row.body,sourceIds:[]}],
    }));
    snapshot.integration={schema:1,sequence:0,versions,bundles:{bundle:{id:'bundle',title:'正文',version:3,publishedVersionId:'brief',createdAt:versions[0].at}},drafts:{},revisions:[],events:[],receipts:{}};
    localStorage.setItem(LOCAL_PROJECTS_KEY,JSON.stringify({...freshLibrary(),activeProjectId:snapshot.project.id,projects:{[snapshot.project.id]:snapshot}}));
  });
  await page.reload({timeout:60000});
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'项目管理',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：成果版式核验'}).click();
  await page.getByRole('button',{name:'成果笔记',exact:true}).click();
  const reader=page.locator('.qsg-reader');
  const version=reader.getByRole('combobox',{name:'已发布报告'});
  await page.evaluate(()=>{const key='quandeck.personal-knowledge.v1';
    let generated, writes=0;
    window.outcomeWrites=()=>writes;
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);
        writes++;
        return true;
      },
      generateOutcomeGuide:async(projectId,requestId)=>{
    if(projectId!=='edition-reader')throw Error('unexpected project');
    const [{LOCAL_PROJECTS_KEY},{readKnowledge},{outcomeGuideSources}]=await Promise.all([
      import('/src/data/projectStorage.ts'),import('/src/data/knowledgeStore.ts'),import('/src/data/outcomeGuide.ts')]);
    const snapshot=JSON.parse(localStorage.getItem(LOCAL_PROJECTS_KEY)).projects[projectId];
    const {sourceKey}=outcomeGuideSources(snapshot,await readKnowledge());
    return generated ??= {id:requestId,sourceKey,at:'2026-12-14T10:00:00Z',template:'research',title:'合成测试成果',
      body:'## 汇总结论\n\n根据 **收藏资料**、**任务结果** 和 **待确认信息** 整理。 [S1]',
      sources:[{id:'S1',at:'2026-12-14T09:00:00Z',title:'测试收藏',status:'收藏资料',materialId:'example'}]};
  }};});
  await page.getByRole('button',{name:'整理成果笔记'}).click();
  await reader.locator('.qsg-pages').getByRole('heading',{name:'汇总结论'}).waitFor();
  assert.equal(await reader.locator('strong[data-answer-highlight]').count(),3);
  assert.equal(await page.getByText('成果笔记草稿',{exact:true}).count(),0);
  await reader.getByRole('button',{name:'S1 · 测试收藏 · 收藏资料',exact:true}).waitFor();
  await reader.getByRole('button',{name:'重新整理成果笔记'}).click();
  await reader.getByRole('status').filter({hasText:'资料没有变化'}).waitFor();
  assert.equal(await page.evaluate(()=>window.outcomeWrites()),1,'unchanged outcome does not rewrite the note');
  await page.reload({timeout:60000});
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'项目管理',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：成果版式核验'}).click();
  await page.getByRole('button',{name:'成果笔记',exact:true}).click();
  await page.getByRole('heading',{name:'汇总结论'}).waitFor();
  await version.selectOption('brief');
  await reader.frameLocator('iframe.qd-html-document').getByRole('heading',{name:'季度观察'}).waitFor();
  assert.equal(await reader.getAttribute('data-template'),'briefing');
  assert.ok(!(await reader.locator('iframe.qd-html-document').getAttribute('sandbox')).includes('allow-scripts'));
  await version.selectOption('report');
  await reader.getByRole('heading',{name:'调研结论'}).waitFor();
  assert.equal(await reader.getAttribute('data-template'),'research');
  await version.selectOption('original');
  await reader.getByText('最初的图文笔记。',{exact:true}).waitFor();
  assert.equal(await reader.getAttribute('data-template'),'notebook');
  await reader.getByRole('navigation',{name:'成果目录'}).waitFor();
  await reader.getByRole('button',{name:'编辑章节「旧版章节」'}).waitFor();
  await reader.getByRole('button',{name:'编辑封面'}).waitFor();
  assert.equal(await page.getByRole('tablist',{name:'旅行攻略视图'}).count(),0);
  const travel=await browser.newPage({viewport:{width:1440,height:920}});
  travel.on('pageerror',error=>errors.push(error.message));
  await travel.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  await travel.route('https://example.org/harbour.webp',route=>route.fulfill({
    path:fileURLToPath(new URL('../src/assets/receipt-scenes/palm-marina-coast.webp',import.meta.url)),contentType:'image/webp',
  }));
  await travel.goto(origin);
  await travel.evaluate(async()=>{
    const {LOCAL_PROJECTS_KEY,createEmptySnapshot,freshLibrary}=await import('/src/data/projectStorage.ts');
    if(window.quandeckDesktop || localStorage.getItem(LOCAL_PROJECTS_KEY))throw Error('Requires an isolated browser profile');
    const snapshot=createEmptySnapshot({id:'legacy-itinerary',name:'日本行程'});
    localStorage.setItem(LOCAL_PROJECTS_KEY,JSON.stringify({...freshLibrary(),activeProjectId:snapshot.project.id,projects:{[snapshot.project.id]:snapshot}}));
    const [{mutateKnowledge},{blankNote},{analysisNoteId}]=await Promise.all([
      import('/src/data/knowledgeStore.ts'),import('/src/components/knowledge/noteDraft.ts'),import('/src/data/projectAnalysisIdentity.ts'),
    ]);
    const {id,name}=snapshot.project;
    const note=blankNote('trip-source');
    note.title='海岸路线收藏';
    note.body='2027 年 2 月 4 日出发。Day 1 乘渡轮抵达港口老街，参观灯塔，12:15–13:00 鱼市午餐已订位，住海滨旅馆。\nDay 2 山谷步道徒步观景，当日返程。';
    note.body+='\n走北门，单买票，仅交通有报价。上午从入口到湖畔散步，徒步 20 分钟，费用待核。https://example.org/map https://example.org/timetable';
    note.body+='\n![港口实景](https://example.org/harbour.webp)';
    note.records=[{id:'route',body:note.body,title:note.title,createdAt:note.createdAt,project:{id,name}}];
    const owner=blankNote(analysisNoteId(id));
    owner.title=name+' · 项目分析';
    owner.projectOutcomeDraft={id:'old-draft',template:'notebook',title:'行前记录',body:'已收藏海岸路线。',
      at:'2026-12-12T10:00:00Z',sources:[]};
    await mutateKnowledge(library=>library.notes.push(note,owner));
  });
  async function openTravel() {
    await travel.reload();
    await travel.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'项目管理',exact:true}).click();
    await travel.getByRole('button',{name:'打开项目：日本行程'}).click();
    await travel.getByRole('button',{name:'行程攻略',exact:true}).click();
  }
  const guide=travel.locator('.qsg-reader[data-template="travel"]');
  const day1=guide.getByRole('article',{name:/^Day 1 · 2[月/]4/});
  const day2=guide.getByRole('article',{name:/^Day 2 · 2[月/]5/});
  await openTravel();
  const planner=travel.getByLabel('旅行攻略编辑器',{exact:true}).filter({visible:true});
  const itinerary=planner.getByRole('tab',{name:'每日行程',exact:true});
  const calendarTab=planner.getByRole('tab',{name:'日历',exact:true});
  // An untyped project with a legacy generic draft must expose trip controls before regeneration.
  assert.equal(await itinerary.getAttribute('aria-selected'),'true');
  await calendarTab.waitFor();
  const organize=planner.getByRole('button',{name:'重新整理成果笔记',exact:true});
  await organize.waitFor();

  // Mock only the desktop boundary. Exercise the actual collection, parser, save and reader.
  async function installTravelHost() {
    const [{LOCAL_PROJECTS_KEY},{KNOWLEDGE_STORAGE_KEY:key},{readKnowledge},
      {outcomeGuideSources,readOutcomeGuide},{projectTripNote}]=await Promise.all([
      import('/src/data/projectStorage.ts'),import('/src/data/knowledgeNotes.ts'),import('/src/data/knowledgeStore.ts'),
      import('/src/data/outcomeGuide.ts'),import('/src/data/projections/projectSpaceCollection.ts'),
    ]);
    const snapshot=JSON.parse(localStorage.getItem(LOCAL_PROJECTS_KEY)).projects['legacy-itinerary'];
    const {id}=snapshot.project;
    window.travelStats={generations:0,writes:0};
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);
        window.travelStats.writes++;
        return true;
      },
      generateOutcomeGuide:async(projectId,requestId)=>{
        const library=await readKnowledge();
        const input=outcomeGuideSources(snapshot,library);
        if(projectId!==id || input.fixedTemplate!=='travel' || !input.sources[0]?.body.includes('山谷步道'))
          throw Error('Missing synthetic travel collection');
        const cached=projectTripNote(library,id)?.projectOutcome;
        if(cached?.sourceKey===input.sourceKey)return cached;
        const harbour=input.pictures.find(item=>item.title.includes('港口实景'));
        if(!harbour)throw Error('Missing collected picture');
        window.travelStats.generations++;
        return readOutcomeGuide({
          template:'travel',title:'海岸两日游',body:'## 行程概览\n\n从港口前往山谷。 [S1]',sourceIds:['S1'],
          travel:{startDate:'2027-02-04',dayCount:2,
            highlights:{destination:'海岸与山谷',activities:'沿岸漫步',food:'港口海鲜',stay:'海景住宿',transport:'渡轮接驳'},
            guides:{preparation:'',entry:'',transfers:'走北门',passes:'单买票',budget:'仅交通有报价',alternatives:''},pictureIds:[],
            days:[
              {day:1,destination:'港口老街',activities:'参观灯塔',food:'鱼市午餐',stay:'海滨旅馆',transport:'乘渡轮抵达',
                steps:[
                  {time:'10:00–10:40',timing:'estimated',category:'activity',from:'入口',to:'湖畔',activity:'散步',transit:'徒步 20 分钟',cost:'待核',note:'[S1]',
                    navigation:'https://example.org/map',booking:'https://example.org/timetable'},
                  {time:'12:15–13:00',timing:'provided',category:'food',from:'湖畔',to:'鱼市',activity:'鱼市午餐',transit:'',cost:'',note:'已订位 [S1]',
                    navigation:'',booking:''},
                ],pictureIds:[harbour.id,harbour.id,'not-in-collection']},
              // Legacy guides may contain a day summary without any timed steps.
              {day:2,destination:'山谷步道',activities:'徒步观景',food:'',stay:'当日返程',transport:'',steps:[],pictureIds:[]},
            ],
            suggestions:['核对山谷末班车，并在步道入口备好午餐。'],
          },
        },requestId,input);
      },
    };
  }
  await travel.evaluate(installTravelHost);
  await organize.click();
  await day1.waitFor();
  await day2.waitFor();
  const summary=guide.getByRole('article',{name:'海岸两日游'});
  await summary.getByRole('heading',{name:'行程总表'}).waitFor();
  const rows=summary.getByRole('table').getByRole('row');
  assert.deepEqual(await rows.evaluateAll(list=>list.map(row=>[...row.cells].map(cell=>cell.innerText))),[
    ['日期','去哪里','怎么玩','吃什么','住哪里','交通'],
    ['Day 1 · 02/04','港口老街','参观灯塔','鱼市午餐','海滨旅馆','乘渡轮抵达'],
    ['Day 2 · 02/05','山谷步道','徒步观景','—','当日返程','—'],
  ]);
  assert.ok(await rows.nth(1).getByRole('cell').first().evaluate(cell=>parseFloat(getComputedStyle(cell).paddingInlineStart)>0));
  for(const [name,text] of [['接驳与步行','走北门'],['交通票券比较','单买票'],['费用与预算','仅交通有报价']]){
    await summary.getByRole('heading',{name}).waitFor();
    await summary.getByText(text,{exact:true}).waitFor();
  }
  const details=day1.locator('.qsg-day-details ul li');
  assert.deepEqual((await details.allTextContents()).map(line=>line.replace(/\s+/g,'')),
    ['目的地港口老街','游玩参观灯塔','餐饮鱼市午餐','住宿海滨旅馆','交通乘渡轮抵达']);
  const colors=await details.locator('strong[data-answer-highlight]').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor));
  assert.ok(new Set(colors).size>=3,'daily fields use distinct colored capsules');
  await day1.getByRole('heading',{name:'分时行程'}).waitFor();
  const step=day1.getByRole('listitem').filter({hasText:'入口 → 湖畔 · 散步'});
  assert.match(await step.innerText(),/10:00–10:40/);
  assert.match(await step.innerText(),/预估 40 分钟/);
  const lunchStep=day1.getByRole('listitem').filter({hasText:'12:15–13:00'});
  assert.match(await lunchStep.innerText(),/鱼市午餐/);
  assert.doesNotMatch(await lunchStep.innerText(),/预估/);
  assert.match(await step.innerText(),/徒步 20 分钟 · 待核/);
  assert.equal(await step.getByRole('link',{name:'导航'}).getAttribute('href'),'https://example.org/map');
  assert.equal(await step.getByRole('link',{name:'预约／时刻'}).getAttribute('href'),'https://example.org/timetable');
  await summary.getByText(/Day 2 还需补齐时段/).waitFor();
  assert.equal(await summary.getByText('现场资料',{exact:true}).count(),0);
  const picture=day1.getByRole('button',{name:/放大图片：.*港口实景/});
  await picture.scrollIntoViewIfNeeded();
  await picture.locator('img').evaluate(image=>image.decode());
  assert.equal(await day1.locator('figure[data-picture-id]').count(),1);
  assert.equal(await day2.locator('figure[data-picture-id]').count(),0);
  await picture.click();
  const preview=travel.getByRole('dialog',{name:/港口实景/});
  await preview.getByRole('button',{name:'关闭图片'}).click();
  await preview.waitFor({state:'hidden'});
  await day2.getByText(/待补充\s*餐饮、交通/).waitFor();
  await guide.getByRole('heading',{name:'吃住行玩特色'}).waitFor();
  await guide.getByText(/港口海鲜/).waitFor();
  await guide.getByRole('heading',{name:'攻略缺项'}).waitFor();
  assert.equal(await guide.getByRole('listitem').filter({hasText:/Day 2 缺少安排/}).count(),2);
  await guide.getByRole('heading',{name:'建议与待核实事项'}).waitFor();
  await guide.getByText('核对山谷末班车，并在步道入口备好午餐。').waitFor();
  assert.equal(await travel.getByText('成果笔记草稿',{exact:true}).count(),0);
  assert.equal(await travel.evaluate(()=>window.travelStats.generations),1);

  const calendar=planner.getByRole('region',{name:'行程日历'});
  const firstDay=calendar.locator('.qpa-cal-day[aria-label="2027-02-04"]');
  const walk=firstDay.getByRole('button',{name:/散步/});
  const lunch=firstDay.getByRole('button',{name:/鱼市午餐/});
  const hike=calendar.locator('.qpa-cal-all-day').getByRole('button',{name:/山谷步道/});
  const adjust=travel.getByRole('dialog',{name:'调整日历安排'});
  let categoryColors;
  async function checkCalendar(time,estimated) {
    await calendarTab.click();
    await walk.waitFor();
    await hike.waitFor();
    assert.equal(await walk.locator('time').innerText(),time);
    assert.equal((await walk.innerText()).includes('预估'),estimated);
    assert.equal(await lunch.locator('time').innerText(),'12:15 – 13:00');
    assert.doesNotMatch(await lunch.innerText(),/预估/);
    const colors=await Promise.all([walk,lunch].map(event=>event.evaluate(node=>getComputedStyle(node).backgroundColor)));
    assert.notEqual(colors[0],colors[1],'activities and meals have distinct calendar backgrounds');
    categoryColors??=colors;
    assert.deepEqual(colors,categoryColors,'calendar category colors survive time changes, reload and regeneration');
    assert.equal(await calendar.getByRole('button',{name:/鱼市午餐/}).count(),1);
    assert.equal(await calendar.getByRole('button',{name:/散步/}).count(),1);
    assert.equal(await calendar.getByRole('button',{name:/山谷步道/}).count(),1);
  }
  await checkCalendar('10:00 – 10:40',true);
  await walk.click();
  assert.equal(await adjust.getByLabel('日期',{exact:true}).inputValue(),'2027-02-04');
  assert.equal(await adjust.getByLabel('开始时间').inputValue(),'10:00');
  assert.equal(await adjust.getByLabel('时长（分钟）').inputValue(),'40');
  await adjust.getByText(/预估 40 分钟，保存后/).waitFor();
  await adjust.getByText(/海滨旅馆/).waitFor();
  assert.equal(await adjust.getByRole('link',{name:'导航'}).getAttribute('href'),'https://example.org/map');
  await adjust.getByRole('button',{name:'取消'}).click();
  await lunch.click();
  assert.equal(await adjust.getByLabel('开始时间').inputValue(),'12:15');
  assert.equal(await adjust.getByLabel('时长（分钟）').inputValue(),'45');
  await adjust.getByRole('button',{name:'取消'}).click();
  await calendar.getByRole('button',{name:'2027-02-05，查看当天'}).click();
  await hike.click();
  assert.equal(await adjust.getByLabel('日期',{exact:true}).inputValue(),'2027-02-05');
  await adjust.getByText(/徒步观景/).waitFor();
  await adjust.getByText(/待补充\s*餐饮、交通/).waitFor();
  await adjust.getByRole('button',{name:'取消'}).click();
  await itinerary.click();

  await guide.getByRole('button',{name:'编辑章节「海岸两日游」'}).click();
  const chapter=guide.getByRole('form',{name:'编辑章节'}).locator('textarea');
  await chapter.fill((await chapter.inputValue())+'\n\n手记保留测试');
  await guide.getByRole('button',{name:'保存章节'}).click();
  await guide.getByText('手记保留测试',{exact:true}).waitFor();
  await openTravel();
  await day1.getByText(/海滨旅馆/).waitFor();
  await day2.getByText(/山谷步道/).waitFor();
  await picture.waitFor();
  await travel.evaluate(installTravelHost);
  await guide.getByRole('button',{name:'重新整理成果笔记'}).click();
  await guide.getByRole('status').filter({hasText:'资料没有变化'}).waitFor();
  await guide.getByText('手记保留测试',{exact:true}).waitFor();
  assert.deepEqual(await travel.evaluate(()=>window.travelStats),{generations:0,writes:0},'reopening preserves manual edits and cached travel results');

  await checkCalendar('10:00 – 10:40',true);
  await walk.click();
  await adjust.getByLabel('开始时间').fill('11:30');
  await adjust.getByLabel('时长（分钟）').fill('20');
  await adjust.getByRole('button',{name:'保存安排'}).click();
  await adjust.waitFor({state:'hidden'});
  await walk.locator('time').filter({hasText:/^11:30/}).waitFor();
  await openTravel();
  await checkCalendar('11:30 – 11:50',false);
  await itinerary.click();

  // Force fresh output with the original 10:00 recommendation after a manual move.
  await travel.evaluate(installTravelHost);
  await travel.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(library=>{
      library.notes.find(note=>note.id==='trip-source').records[0].body+='\n补充线索，步道入口有饮水点。';
    });
  });
  await guide.getByRole('button',{name:'重新整理成果笔记'}).click();
  await guide.getByRole('status').filter({hasText:'已整理到成果笔记'}).waitFor();
  assert.equal(await travel.evaluate(()=>window.travelStats.generations),1);
  await guide.getByText('手记保留测试',{exact:true}).waitFor();
  await checkCalendar('11:30 – 11:50',false);

  assert.deepEqual(errors,[]);
  console.log('Outcome notebook editions preserved the original reader, rendered HTML in the restricted iframe and verified travel chapters, images, timetables, missing details, suggestions, saved edits, cache reuse, estimated and provided times, legacy project navigation and category colors and persistent calendar adjustments.');
} finally {
  await browser.close();
}
