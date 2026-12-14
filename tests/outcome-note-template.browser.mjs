import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
  const page=await browser.newPage({viewport:{width:1440,height:920}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
  await page.goto(origin);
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
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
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
    return generated ??= {id:requestId,sourceKey:'same-input',at:'2026-12-14T10:00:00Z',template:'research',title:'合成测试成果',
      body:'## 汇总结论\n\n根据 **收藏资料**、**任务结果** 和 **待确认信息** 整理。 [S1]',
      sources:[{id:'S1',at:'2026-12-14T09:00:00Z',title:'测试收藏',status:'收藏资料',materialId:'example'}]};
  }};});
  await page.getByRole('button',{name:'整理成果笔记'}).click();
  await reader.locator('.qsg-pages').getByRole('heading',{name:'汇总结论'}).waitFor();
  assert.equal(await reader.locator('strong[data-answer-highlight]').count(),3);
  assert.equal(await page.getByText('成果笔记草稿',{exact:true}).count(),0);
  await reader.getByRole('button',{name:'S1 · 测试收藏 · 收藏资料'}).waitFor();
  await reader.getByRole('button',{name:'重新整理成果笔记'}).click();
  await reader.getByRole('status').filter({hasText:'资料没有变化'}).waitFor();
  assert.equal(await page.evaluate(()=>window.outcomeWrites()),1,'unchanged outcome does not rewrite the note');
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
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
  await travel.goto(origin);
  await travel.evaluate(async()=>{
    const {LOCAL_PROJECTS_KEY,createEmptySnapshot,freshLibrary}=await import('/src/data/projectStorage.ts');
    const snapshot=createEmptySnapshot({id:'outcome-empty-travel',name:'无日程的旅行',outcomeNoteTemplate:'travel'});
    localStorage.setItem(LOCAL_PROJECTS_KEY,JSON.stringify({...freshLibrary(),activeProjectId:snapshot.project.id,projects:{[snapshot.project.id]:snapshot}}));
  });
  await travel.reload();
  await travel.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
  await travel.getByRole('button',{name:'打开项目：无日程的旅行'}).click();
  await travel.getByRole('button',{name:'成果笔记',exact:true}).click();
  await travel.locator('.qsg-reader').getByRole('button',{name:'整理成果笔记',exact:true}).waitFor();

  assert.deepEqual(errors,[]);
  console.log('Outcome notebook editions preserved the original reader, rendered HTML in the restricted iframe and selected the research layout.');
} finally {
  await browser.close();
}
