import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:920}});
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173');
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor();
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    if(window.quandeckDesktop||(await api.listProjects()).length)throw Error('Requires an isolated profile');
    const name='青森旅行';
    const {projectId}=await api.createProject({name});
    const note=blankNote('trip-sync-source');
    note.title='旅行碎片'; note.body='路上可能想停一停。';
    note.records=['美术馆','溪流'].map((title,i)=>({id:'record-'+i,body:'我的摘录 '+title,title,createdAt:note.createdAt,project:{id:projectId,name}}));
    await mutateKnowledge(l=>l.notes.push(note));
  });
  await page.reload({timeout:60000});
  async function openNote(){
    await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    const open=page.getByRole('button',{name:'旅行碎片',exact:true});
    const toggle=page.getByRole('button',{name:'青森旅行 · 行程攻略'});
    await open.or(toggle).first().waitFor();
    if (await open.isVisible()) await open.click();
    await toggle.waitFor();
    if (await toggle.getAttribute('aria-expanded')!=='true') await toggle.click();
    await editor.waitFor();
  }
  async function openProject(){
    await nav.getByRole('button',{name:'项目管理',exact:true}).click();
    await page.getByRole('button',{name:'打开项目：青森旅行'}).click();
    await page.getByRole('button',{name:'行程攻略',exact:true}).click();
  }
  const editor=page.getByLabel('旅行攻略编辑器',{exact:true}).filter({visible:true});
  async function edit(title){
    await editor.locator('.qtrip-row').filter({hasText:title}).dblclick();
  }
  await openNote();
  await editor.getByText('2 项待安排',{exact:true}).waitFor();
  await edit('溪流');
  await editor.getByRole('textbox',{name:'标题',exact:true}).fill('溪流散步');
  await editor.getByRole('combobox',{name:'安排到'}).selectOption('day-1');
  await editor.getByRole('button',{name:'保存条目'}).click();
  await editor.getByRole('heading',{name:'溪流散步',exact:true}).waitFor();
  await openProject();
  const guide=editor.getByRole('tabpanel').locator('.qsg-reader');
  await guide.getByRole('heading',{name:'溪流散步',exact:true}).waitFor();
  await guide.getByRole('button',{name:'编辑行程',exact:true}).first().click();
  await edit('溪流散步');
  await editor.getByRole('textbox',{name:'详情',exact:true}).fill('下午沿溪散步，预留休息时间。');
  await editor.getByRole('button',{name:'保存条目'}).click();
  await editor.getByText('条目已保存在本机',{exact:true}).waitFor();
  await openNote();

  await editor.getByText('下午沿溪散步，预留休息时间。',{exact:true}).waitFor();
  await editor.getByRole('tab',{name:'想去',exact:true}).click();
  const remaining=editor.getByRole('region',{name:'待安排'}).locator('.qtrip-row');
  assert.equal(await editor.getByRole('region',{name:'已排入行程'}).getByRole('button',{name:'查看 Day 1 的溪流散步'}).count(),1);
  assert.equal(await remaining.count(),1);
  await remaining.filter({hasText:'美术馆'}).click();
  await editor.getByRole('button',{name:'移除 美术馆'}).click();
  await page.getByRole('button',{name:'移除条目',exact:true}).click();
  await editor.getByText('条目已移除',{exact:true}).waitFor();
  await page.reload({timeout:60000});
  await openNote();
  await editor.getByRole('tab',{name:'想去',exact:true}).click();
  assert.equal(await editor.locator('.qtrip-row').filter({hasText:'美术馆'}).count(),0,'excluded source stays out of the rendered guide');
  const placed=editor.getByRole('region',{name:'已排入行程'});
  assert.equal(await placed.getByRole('button').count(),1,'an all-scheduled wishlist keeps the existing stop');
  await placed.getByRole('button',{name:'查看 Day 1 的溪流散步'}).click();
  await editor.getByText('下午沿溪散步，预留休息时间。',{exact:true}).waitFor();
  assert.equal(await editor.getByRole('tab',{name:'每日行程',exact:true}).getAttribute('aria-selected'),'true');
  const result=await page.evaluate(async()=>{
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const library=await readKnowledge();
    const source=library.notes.find(row=>row.id==='trip-sync-source');
    const plan=library.notes.find(row=>row.projectTripPlan)?.projectTripPlan;
    return {
      body:source.body,originals:source.records.map(record=>[record.title,record.body]),
      items:plan.days[0].items.map(item=>[item.title,item.body]),ideas:plan.ideas.length,
      exclusions:plan.hiddenSourceIds.length,
    };
  });
  assert.deepEqual(errors,[]);
  assert.deepEqual(result,{
    body:'路上可能想停一停。',originals:[['美术馆','我的摘录 美术馆'],['溪流','我的摘录 溪流']],
    items:[['溪流散步','下午沿溪散步，预留休息时间。']],ideas:0,exclusions:1,
  });
  console.log('PASS: two old collections appear automatically, note → project → note edits, removing from this itinerary persists and preserves both original records.');
} finally {await browser.close();}
