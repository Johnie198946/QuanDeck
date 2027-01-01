import assert from 'node:assert/strict';
import {openProjectReading} from './fixtures/open-project-reading.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
await withIsolatedPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai'},async page=>{
  const issues=[];
  const out=process.env.QUANDECK_UI_OUTPUT;
  const shot=async id=>{if(out)await page.screenshot({path:out+'/workspace-'+id+'.png'});};
  page.on('pageerror',error=>issues.push(error.message));
  page.setDefaultTimeout(8500);
  const key='quandeck.personal-knowledge.v1';
  const quote='第一次来海湾小镇，建议去哪儿？';
  const title='海湾两日';
  try {
    let repository;
    page.on('request',request=>{if(new URL(request.url()).pathname==='/src/data/repository.ts')repository=request.url();});
    await page.route('**/test-canvas',r=>r.fulfill({contentType:'text/html',
      body:'<script>parent.postMessage({mapReady:true},location.origin)</script>'}));
    await page.goto(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173');
    const library=page.getByRole('button',{name:'帮你记',exact:true});
    await library.waitFor();
    const id=await page.evaluate(async({key,title,quote,repository})=>{
      const {localDataSource:api}=await import(repository);
      const {projectId}=await api.createProject({name:title});
      const at=new Date().toISOString();
      const places=['松林美术馆','栈桥公园','港湾咖啡'].map((name,index)=>({name,
        lat:34+index*.012,lon:138+index*.023,area:index?'南岸':'北岸',
        description:['临水画廊，适合雨天慢慢看。','沿石堤看日落。','可在露台休息。'][index],
        category:index===2?'cafe':'attraction',sourceUrl:'https://example.org/place/'+index}));
      const note={id:'seaside',specProjectId:projectId,title,body:quote+'\n\n'+'留半天时间看展览和散步。\n\n'.repeat(40),createdAt:at,updatedAt:at,
        revision:1,attachments:[],history:[],expansions:[{id:'first',at,question:quote,selection:{quote,offset:0},sourceIds:[],
        discussionProjectId:projectId,discussionProjectName:title,
        answer:'建议先去 **松林美术馆**，再顺着海岸散步。\n\n## 北岸半日\n\n沿海的步道可以走到港口，想少走一些就只绕展馆一圈。\n\n## 返程\n\n若遇雨，在港湾咖啡休息。末班车时间需要确认。',
        travelCards:[{kind:'places',title:'海湾散步',places}]}]};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
      return projectId;
    },{key,title,quote,repository});
    const go=async()=>{
      await page.reload();await library.click();
      await page.evaluate(key=>{
        window.maps=[];window.questions=[];
        window.quandeckDesktop={
          readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(before,after)=>{
            if(localStorage.getItem(key)!==before)return false;
            localStorage.setItem(key,after);return true;
          },
          copyKnowledgeRich:async({plain,html,png})=>{window.clip={plain,html,bytes:png.byteLength};},
          googleNoteMapFrame:async arg=>{window.maps.push(arg);return location.origin+'/test-canvas';},
          noteRouteChoices:async()=>({routes:[]}),
          expandKnowledge:async request=>{window.questions.push(request);return {answer:'下午先参观北岸展览。',sourceIds:[],
              ...(request.discussionProjectId&&{discussionProjectId:request.discussionProjectId,discussionProjectName:'海湾两日'})};}
        };
      },key);
      await openProjectReading(page,title);
    };
    await go();
    const editor=page.getByRole('textbox',{name:'笔记正文'}),places=editor.locator('.qtrip-receipt-places');
    const tabs=name=>page.getByRole('tab',{name,exact:true});
    const calendar=page.getByRole('button',{name:'查看日历'});
    await places.waitFor();
    await page.locator('.qr-context-map iframe[data-note-map-frame]').first().waitFor();
    assert.deepEqual(await page.evaluate(()=>window.maps[0].stops.map(p=>p.label)),['松林美术馆','栈桥公园','港湾咖啡']);
    await editor.getByRole('heading',{name:'北岸半日'}).waitFor();
    assert.equal(await places.locator('.q-place-row').count(),3);
    assert.equal(await places.locator('iframe').count(),0);
    assert.equal(await page.getByRole('button',{name:/查验/}).count(),0);
    await places.locator('.q-map-static').scrollIntoViewIfNeeded();
    await shot('places');
    for(let i=0;i<6;i++){
      await page.locator('.qr-reading-main').evaluate(el=>{el.scrollTop=el.scrollHeight;});
      await places.locator('.q-map-static').scrollIntoViewIfNeeded();
    }
    assert.equal(await page.evaluate(()=>window.maps.length),1);
    await places.getByRole('button',{name:'复制地图卡片 · 海湾散步'}).click();
    await page.waitForFunction(()=>window.clip?.bytes>1000);
    const clip=await page.evaluate(()=>window.clip);
    assert.match(clip.plain,/1\. 松林美术馆/);assert.match(clip.html,/example\.org\/place\/1/);
    const save=places.getByRole('button',{name:'收藏 · 栈桥公园',exact:true});
    await save.click();
    await places.getByRole('button',{name:'已收藏 · 栈桥公园',exact:true}).waitFor();
    const stored=await page.evaluate(async({id,key})=>{
      const {getProjectSpaceCollection}=await import('/src/data/projections/projectSpaceCollection.ts');
      const rows=getProjectSpaceCollection(JSON.parse(localStorage.getItem(key)),id);
      return rows.map(r=>[r.title,r.tripMap.stops[0].label,r.answerSnapshot.cards[0].places.length]);
    },{id,key});
    assert.deepEqual(stored,[['栈桥公园','栈桥公园',1]]);
    const mapActions=page.locator('.qr-document-map .qr-map-actions');
    await mapActions.getByRole('button',{name:/复制地图卡片/}).click();
    await page.waitForFunction(()=>window.clip?.plain?.includes('3. 港湾咖啡'));
    await mapActions.getByRole('button',{name:/^收藏 ·/}).click();
    await page.getByRole('dialog',{name:'收藏地图到项目'}).getByRole('button',{name:title}).click();
    await mapActions.getByRole('button',{name:/已收藏/}).waitFor();
    // The project may have created a separate conversation note ahead of this one.
    const recorded=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes
      .find(note=>note.id==='seaside').records.find(record=>record.tripMap?.stops.length===3),key);
    assert.equal(recorded.answerSnapshot.cards[0].places[2].category,'cafe');
    assert.equal(await page.evaluate(()=>window.maps.length),1,'saving the entire map does not remount the map');
    await shot('map-saved');
    await calendar.click();const modal=page.locator('dialog.is-calendar');
    await modal.waitFor();
    await modal.getByText('海湾两日',{exact:true}).waitFor();
    await shot('calendar');
    await page.keyboard.press('Escape');
    await modal.waitFor({state:'detached'});
    await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='查看日历');
    await tabs('工作').click();
    const work=page.getByRole('tabpanel',{name:'工作'});
    const question=work.locator('.qn-work-open').filter({hasText:quote});
    assert.equal(await work.locator('.qtrip-receipt-places,.qr-update-document').count(),0);
    assert.equal(await editor.locator('.qnr-inline-answers').count(),0);
    await shot('highlights');
    await question.click();
    const chat=work.getByRole('region',{name:'笔记回答'}),input=chat.getByRole('textbox',{name:'追问'});
    await chat.locator('.qn-work-text').getByText(/末班车/).waitFor();
    await input.fill('雨天下午怎么安排？');
    await question.click();await question.click();
    assert.equal(await input.inputValue(),'雨天下午怎么安排？');
    assert.ok(await chat.getByRole('button',{name:'选择项目背景'}).evaluate(el=>el.getBoundingClientRect().width>68));
    await shot('conversation');
    await chat.getByRole('button',{name:'发送追问'}).click();
    await chat.getByText('下午先参观北岸展览。').waitFor();
    assert.equal(await page.evaluate(()=>window.questions[0].parentAnswerId),'first');
    await work.getByRole('button',{name:'提问',exact:true}).click();
    await work.getByRole('textbox',{name:'新问题'}).fill('还能看什么展览？');
    await work.getByRole('button',{name:'发送问题'}).click();
    await page.waitForFunction(()=>window.questions.length===2);
    assert.equal(await page.evaluate(()=>window.questions[1].parentAnswerId??''),'');
    await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes.find(note=>note.id==='seaside').expansions.length===3,key);
    await go();
    await tabs('工作').click();
    await question.click();
    await chat.getByRole('combobox',{name:'选择历史回复'}).selectOption('answer:first');
    const restored=chat.locator('.qtrip-receipt-places');
    await restored.waitFor();
    assert.equal(await restored.getByRole('button',{name:'已收藏 · 栈桥公园'}).isDisabled(),true);
    assert.deepEqual(issues,[]);
    console.log('PASS linked map, offline scroll, clipboard PNG, persistent favorite, calendar and inline answer history including a follow-up and a new question.');
  } catch(e){await shot('failure');console.error(issues,(await page.locator('body').innerText()).slice(-500));throw e;}
});
