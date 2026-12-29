import assert from 'node:assert/strict';

// Inject into the test transport only. Live runs must receive these fields
// from the user's official Atlas over a read-only connection.
export function withTestTimes(response){
  const source='https://example.org/visitor-hours';
  for(const row of response.items)if(row.name==='中尊寺'||row.name==='富冈制丝厂'){
    row.timing={checked:Math.floor(Date.now()/1000)-30,
      visit:{source,low:60,high:row.name==='中尊寺'?120:90,scope:'参观'},
      gate:{source,scope:'参观',closed:[],periods:[
        {from:'01-01',to:'12-31',open:'08:30',close:'16:30',last:'16:20',cutoff:'ticket'}]}};
  }
  // Deliberately different from the live durations. The renderer cannot
  // succeed by shipping a local list of places or a fixed route estimate.
  const leg=(from,to,minutes,mode)=>({from,to,minutes,mode,source});
  for(const row of response.items){
    if(row.name==='中尊寺')row.timing.access=[leg('中尊寺','甲站',15,'walk'),leg('甲站','乙站',75,'train')];
    if(row.name==='净土滨')row.timing={checked:Math.floor(Date.now()/1000)-30,
      access:[leg('乙站','丙站',120,'train'),leg('丙站','净土滨',30,'bus')]};
  }
  return response;
}

const question='东京-群马县-岩手县一线有哪些好玩的？';
export async function runRoute({page,b,tab,data,jobs,searches,calls,nav,live}){
  const shot=async name=>{
    if(!process.env.QUANDECK_SHOT_DIR)return;
    // Capture the settled preview. Time to the first interaction is measured
    // independently, before the image, sheet and rail transitions settle.
    await page.evaluate(async()=>{
      await new Promise(requestAnimationFrame);
      await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getComputedTiming().endTime<700).map(a=>a.finished));
    });
    await page.screenshot({path:process.env.QUANDECK_SHOT_DIR+'/'+name+'.png'});
  };
  assert.equal((await data()).length,0);
  const seed=page.getByLabel('写下想法',{exact:true});
  await seed.fill(question);
  const begin=performance.now();
  await seed.press('Enter');
  const chat=page.locator('.qds-chat');
  const heart=b('聊天中想去 · 中尊寺',chat);
  await chat.locator('.qds-suggestion').filter({hasText:'中尊寺'}).first().hover();
  await heart.click({trial:true});
  const visible=Math.round(performance.now()-begin);
  console.log(live?'live':'fixture','route clickable ms',visible,'server ms',searches[0]?.ms);
  assert.equal(searches.length,1);
  assert.equal(new Set(searches[0].keys).size,3);
  assert.ok(searches[0].keys.every(k=>/^[a-f0-9]{64}$/.test(k)));
  assert.equal(calls.length,1);
  assert.equal(jobs.size,1);
  assert.equal((await data()).length,0);
  const ideas=page.locator('.qds-ideas');
  await ideas.waitFor();
  await ideas.getByText('东京 → 群马 → 岩手',{exact:true}).first().waitFor();
  const cards=ideas.locator('.qds-tile strong');
  assert.deepEqual((await cards.allTextContents()).slice(0,3),['浅草寺','富冈制丝厂','中尊寺']);
  assert.equal(await ideas.getByRole('searchbox',{name:'搜索旅行地点'}).count(),0);
  assert.match(await ideas.innerText(),/60–120 分钟/);
  await shot('01-route');
  await heart.click();
  await ideas.locator('.qds-saved-time').filter({hasText:'1 处想去'}).waitFor();
  await b('想去 · 富冈制丝厂',ideas).first().click();
  await ideas.locator('.qds-saved-time').filter({hasText:'2 处想去'}).waitFor();
  assert.match(await ideas.locator('.qds-saved-time').innerText(),/2 小时.*3 小时 30 分.*路程另计/);
  await b('想去 · 净土滨',ideas).first().click();
  const path=ideas.locator('.qds-reference-path');
  await path.locator('summary').click();
  assert.match(await path.innerText(),live?/4 小时 17 分/:/4 小时/);
  assert.equal(await path.locator('li').count(),4);
  assert.match(await path.innerText(),/反向需另查/);
  if(live){
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.qds-ideas .qds-tile img')).filter(img=>img.naturalWidth>100).length>=3);
    console.log('visible first three photos by ms',Math.round(performance.now()-begin));
  }
  await shot('02-save');
  const staged=(await data())[0];
  assert.equal(staged.studio.favorites.length,3);
  assert.equal(staged.studio.turns[0].candidates.catalog.ready,true);
  assert(!staged.projectTripPlan);
  jobs.get(calls[0]).done.resolve('这两处先按各自的参观时间考虑。');
  await chat.getByText('这两处先按各自的参观时间考虑。',{exact:true}).first().waitFor();
  assert.deepEqual((await data())[0].studio.favorites,staged.studio.favorites);
  await chat.getByRole('button',{name:/收起侧栏|收起一起梳理/}).first().click();
  const finder=page.getByRole('searchbox',{name:'搜索旅行地点'});
  await finder.waitFor();
  await finder.fill('岩手县→群马县→东京沿途玩什么？');
  await b('沿线找地点').waitFor();
  assert.equal(await b('创建地点').count(),0);
  assert.equal(searches.length,1);
  await finder.press('Escape');
  await b('展开一起梳理').click();
  await finder.waitFor({state:'hidden'});
  await tab('探索').click();
  const explore=page.locator('.qds-explore');
  assert.equal(await page.getByLabel('说说想玩什么',{exact:true}).count(),0);
  await b('安排中尊寺',explore).click();
  const editor=page.locator('.qds-plan-editor');
  const start=editor.getByLabel('开始时间',{exact:true}),duration=editor.getByLabel('停留分钟',{exact:true});
  const preview=editor.getByRole('group',{name:'时间预览'});
  assert.equal(await duration.inputValue(),'90');
  await b('设置日期',editor).click();
  const day=editor.locator('.qr-calendar-days button[data-cursor=true]').first();
  const date=await day.getAttribute('aria-label');
  await day.click();
  await editor.getByLabel('行程天数').fill('2');
  await start.fill('16:25');
  await preview.getByText(/停止发券|最后入场|超出/).waitFor();
  const fix=preview.getByRole('button',{name:/试试/});
  await fix.waitFor();
  assert(!(await data())[0].projectTripPlan);
  assert.equal(await editor.locator('.qds-ok:visible').count(),0);
  assert.equal(await editor.locator('.qds-rail-track [data-issue]').count(),1);
  await shot('03-window');
  await fix.click();
  assert.notEqual(await start.inputValue(),'16:25');
  const newTime=await start.inputValue();
  assert(!(await data())[0].projectTripPlan);
  await shot('04-preview');
  await editor.locator('footer .qr-primary-action').click();
  await editor.waitFor({state:'hidden'});
  await tab('行程').click();
  const rail=page.getByRole('group',{name:'第 1 天用时'});
  await rail.waitFor();
  assert.match(await rail.innerText(),/停留\s*1 小时 30 分/);
  const schedule=(await data())[0].projectTripPlan;
  assert.equal(schedule.schedule.startDate,date);
  assert.equal(schedule.days[0].items.length,1);
  assert.equal(schedule.days[0].items[0].visitTime.start,newTime);
  await shot('05-time');
  await b('调整 中尊寺').first().click();
  await duration.fill('120');
  await preview.getByText(/超出/).waitFor();
  await b('取消',editor).click();
  assert.deepEqual((await data())[0].projectTripPlan,schedule);
  await tab('探索').click();
  await b('安排净土滨',explore).click();
  await editor.getByLabel('安排到哪天',{exact:true}).selectOption('0');
  await start.fill('19:00');
  await preview.getByText(/这条走法还差/).waitFor();
  assert.equal(await preview.locator('[data-part="reference"]').count(),1);
  assert.equal(await editor.getByText('到达前步行',{exact:true}).count(),0);
  assert.equal(await preview.locator('.qds-reference-path a').count(),4);
  assert.match(await preview.innerText(),live?/1 小时 47 分/:/1 小时 30 分/);
  assert.match(await preview.innerText(),/未计等车和换乘/);
  await shot('05a-transfer');
  const next=preview.getByRole('button',{name:/试试第 2 天/});
  await next.click();
  assert.equal(await editor.getByLabel('安排到哪天',{exact:true}).inputValue(),'1');
  await preview.getByText(/住宿地点和次日出发时间待核/).waitFor();
  await shot('05b-next-day');
  assert.deepEqual((await data())[0].projectTripPlan,schedule);
  await editor.locator('footer .qr-primary-action').click();
  await editor.waitFor({state:'hidden'});
  const updated=(await data())[0].projectTripPlan;
  assert.equal(updated.days[1].items[0].title,'净土滨');
  assert.deepEqual(updated.days[0].items,schedule.days[0].items);
  // The first empty interval before a visit might be hours before dinner.
  // Correct the cutoff locally and verify that "pick" alone doesn't save.
  for(const [title,at,rule,late,offer,frame] of [
    ['晚餐','18:25','最晚 18:00 入席',25,'17:45','05c-dinner'],
    ['旅馆入住','19:30','前台最迟 19:00 入住',30,'18:45','05d-checkin']
  ]){
    await b('加一站').click();
    await editor.waitFor();
    await editor.getByLabel('安排到哪天',{exact:true}).selectOption('0');
    const name=editor.getByLabel('名称',{exact:true});
    await name.fill(title);
    assert.equal(await name.getAttribute('aria-expanded'),'false');
    assert.equal(await editor.getByRole('listbox').count(),0);
    if(title==='晚餐'){
      await name.fill('晚餐小馆');
      assert.equal(await name.getAttribute('aria-expanded'),'true');
      await name.fill(title);
      assert.equal(await name.getAttribute('aria-expanded'),'false');
    }
    await start.fill(at);
    const memo=editor.getByLabel('我的备注',{exact:true});
    await memo.fill('已取消'+rule);
    const warning=editor.getByText(new RegExp('会晚 '+late+' 分钟'));
    assert.equal(await warning.count(),0);
    const begin=performance.now();
    await memo.fill(rule);
    await warning.first().waitFor();
    const pick=preview.getByRole('button',{name:new RegExp('^试试 '+offer)});
    await pick.waitFor();
    console.log('deadline preview ms',title,Math.round(performance.now()-begin));
    assert.equal(await warning.count(),1);
    assert.equal(await editor.locator('.qds-time-choices button').count(),0);
    await shot(frame);
    await pick.click();
    assert.equal(await start.inputValue(),offer);
    await warning.first().waitFor({state:'hidden'});
    await preview.waitFor();
    assert.ok(await b('加入行程',editor).isEnabled());
    await b('取消',editor).click();
    assert.deepEqual((await data())[0].projectTripPlan,updated);
    assert.equal(calls.length,1);
  }
  await tab('地图').click();
  const map=page.getByRole('searchbox',{name:'搜索地图地点'});
  const prompt=page.getByLabel('继续梳理',{exact:true});
  assert.equal(await map.count(),0);
  const submit=live?prompt:map;
  if(!live)await b('搜索地图地点').click();
  await submit.fill('岩手县→群马县→东京沿途玩什么？');
  if(live)await chat.getByText(/岩手 → 群马 → 东京 · 沿线找地点/).waitFor();
  assert.equal(searches.length,1);
  const mapBegin=performance.now();
  await submit.press('Enter');
  const names=page.locator('.qds-map-options b');
  await names.nth(5).waitFor();
  assert.deepEqual((await names.allTextContents()).slice(0,3),['中尊寺','富冈制丝厂','浅草寺']);
  assert.match(await page.locator('.qds-map-find [role=status]').innerText(),/岩手 → 群马 → 东京/);
  console.log('map route ms',Math.round(performance.now()-mapBegin),'server ms',searches.at(-1)?.ms);
  assert.equal(await tab('地图').getAttribute('aria-selected'),'true');
  assert.equal(searches.length,2);
  assert.equal(calls.length,2);
  assert.equal(await page.getByRole('group',{name:'选择地图日期'}).locator('[aria-pressed=true]').count(),0);
  if(process.env.QUANDECK_TEST_TERRAIN==='1'){
    await page.locator('.leaflet-tile-loaded').first().waitFor({timeout:14000});
    await page.waitForFunction(()=>{
      const drawn=document.querySelectorAll('.leaflet-tile-loaded').length;
      return drawn>=4&&drawn===document.querySelectorAll('.leaflet-tile').length&&
        [...document.querySelectorAll('.leaflet-tile-loaded')].every(el=>getComputedStyle(el).opacity==='1');
    },null,{timeout:14000});
    console.log('map rendered',await page.locator('.leaflet-tile-loaded').count());
  }
  const results=page.getByRole('button',{name:'岩手 → 群马 → 东京 · 6 处',exact:true});
  await results.waitFor();
  assert.equal(await map.count(),0);
  if(!live){
    const warning=page.locator('.qds-atlas .qr-map-unavailable');
    await warning.filter({hasText:'底图暂时无法载入'}).waitFor();
    const status=await warning.boundingBox();
    const credits=await page.locator('.qds-atlas .qr-map-source').boundingBox();
    const bar=await page.locator('.qds-map-head').boundingBox();
    assert.ok(status.y>bar.y+bar.height&&status.x+status.width<=credits.x);
  }
  await shot('06-map');
  await results.press('Enter');
  assert.equal(await results.getAttribute('aria-expanded'),'false');
  assert.equal(await names.count(),0);
  await results.press('Space');
  await names.nth(5).waitFor();
  await page.locator('.qds-map-option').first().press('Escape');
  assert.ok(await results.evaluate(el=>el===document.activeElement));
  assert.equal(await results.getAttribute('aria-expanded'),'false');
  await results.click();
  await names.nth(5).waitFor();
  assert.equal(await map.count(),0);
  assert.equal(searches.length,2);
  assert.equal(calls.length,2);
  jobs.get(calls[1]).done.resolve('这次从岩手出发。');
  await chat.getByText('这次从岩手出发。',{exact:true}).first().waitFor();
  assert.deepEqual((await data())[0].projectTripPlan,updated);
  await page.setViewportSize({width:980,height:760});
  await page.emulateMedia({reducedMotion:'reduce'});
  await tab('行程').click();
  await rail.waitFor();
  assert.equal(await rail.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await page.getByRole('group',{name:'第 2 天用时'}).getByText(/住宿地点和次日出发时间待核/).waitFor();
  await shot('07-narrow');
  await page.reload();
  await nav.waitFor();
  const reopened=(await data())[0];
  assert.deepEqual(reopened.projectTripPlan,updated);
  assert.equal(reopened.studio.favorites.length,3);
  const openSaved=async()=>{
    await b('展开导航').click();
    await b('笔记库',page.getByRole('dialog',{name:'工作台导航'})).click();
    await page.getByLabel('搜索笔记',{exact:true}).waitFor();
    await page.locator('[data-library-id="'+reopened.id+'"]').click();
    await tab('行程').click();
    await rail.waitFor();
    assert.equal(calls.length,2);
    assert.equal(searches.length,2);
  };
  await openSaved();
  await page.getByRole('group',{name:'第 2 天用时'}).getByText(/住宿地点和次日出发时间待核/).waitFor();
  await shot('08-return');
  assert.deepEqual((await data())[0].projectTripPlan,updated);
  await page.setViewportSize({width:1440,height:900});
  await shot('09-return-wide');
  console.log('PASS open saved note through library, both days visible, no extra agent and search');

  for(const [label,at,minutes,rule,expect,late,frame] of [
    ['晚餐','18:25',60,'最晚 18:00 入席','17:45',25,'10-save-dinner'],
    ['旅馆入住','19:30',30,'前台最迟 19:00 入住','18:55',30,'11-save-checkin']
  ]){
    const before=(await data())[0].projectTripPlan;
    await b('加一站').click();
    await editor.getByLabel('安排到哪天',{exact:true}).selectOption('0');
    await editor.getByLabel('名称',{exact:true}).fill(label);
    await duration.fill(String(minutes));
    await start.fill(at);
    await editor.getByLabel('我的备注',{exact:true}).fill(rule);
    const warning=editor.getByText(new RegExp('会晚 '+late+' 分钟'));
    await warning.first().waitFor();
    assert.equal(await warning.count(),1);
    assert.equal(await editor.getByRole('region',{name:'当天衔接'}).count(),0);
    if(label==='旅馆入住'){
      const options=preview.getByRole('group',{name:'可选时段'});
      assert.deepEqual(await options.getByRole('button').allTextContents(),['试试 18:55','试试 17:05']);
      await shot('11a-two-options');
    }
    await preview.getByRole('button',{name:new RegExp('^试试 '+expect)}).press('Enter');
    await warning.first().waitFor({state:'hidden'});
    assert.equal(await start.inputValue(),expect);
    assert.ok(await preview.evaluate(el=>el===document.activeElement));
    assert.deepEqual((await data())[0].projectTripPlan,before);
    if(label==='旅馆入住')assert.match(await preview.innerText(),/间隔 10 分钟，路程待核.*仅余 5 分钟/);
    await shot(frame);
    await b('加入行程',editor).click();
    await editor.waitFor({state:'hidden'});
    const saved=(await data())[0].projectTripPlan;
    const picked=saved.days[0].items.find(i=>i.title===label);
    assert.equal(picked.visitTime.start,expect);
    assert.equal(picked.visitTime.minutes,minutes);
    assert.equal(picked.travelerNote,rule);
    assert.deepEqual(saved.days[0].items[0],updated.days[0].items[0]);
    assert.deepEqual(saved.days[1],updated.days[1]);
    console.log('PASS confirmed',label,expect,minutes,'minutes, no effect on first stop or second day');
  }
  const settled=(await data())[0].projectTripPlan;
  assert.deepEqual(settled.days[0].items.map(i=>i.visitTime.start),['15:00','17:45','18:55']);
  await page.reload();
  await nav.waitFor();
  await openSaved();
  assert.deepEqual((await data())[0].projectTripPlan,settled);
  await rail.getByText(/间隔 10 分钟，路程待核.*仅余 5 分钟/).waitFor();
  await page.getByRole('group',{name:'第 2 天用时'}).getByText(/未计餐宿绕行/).waitFor();
  await shot('12-services-reopened');
  await rail.locator('summary').first().click();
  await rail.getByText(/仅余 15 分钟/).waitFor();
  await shot('13-time-detail');
  assert.equal(calls.length,2);
  assert.equal(searches.length,2);
  console.log('PASS second reopen, four entries and both deadlines, no extra agent or search');
  console.log('PASS route preview, delayed provider, selection, correction before save, undo by cancel, map route, compact and reload');
}
