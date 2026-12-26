import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage();
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const report=await page.evaluate(async()=>{
    const {collectTripBatch,readTripPlan,saveTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const {analysisNoteId}=await import('/src/data/projectAnalysisIdentity.ts');
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {loadItineraryDiagram,loadRouteAtlasArtwork}=await import('/src/data/maps/routeAtlasArtwork.ts');
    const {removeOutputFile}=await import('/src/data/outputFiles.ts');
    if(window.quandeckDesktop || (await readKnowledge()).notes.length)throw Error('Requires an empty, isolated web profile');
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const name='京都换乘';
    const {projectId:project}=await api.createProject({name,outcomeNoteTemplate:'travel'});
    const read=async()=>readTripPlan(await readKnowledge(),project,name);
    const first=await read();
    const source={id:'source-1',title:'机场到祇园',text:'我从大阪关西机场搭乘JR/机场大巴，前往京都站，并在京都站换乘公交，前往祇园，走路前往“Rinnホテル 祇園花とうろ”旅馆入住。',images:[]};
    const target={dayId:first.days[0].id};
    const plan=await collectTripBatch(project,name,[source],target);
    const item=plan.days[0].items[0],{route,artwork}=item.routeAtlas;
    if(artwork.noteId!==analysisNoteId(project))throw Error('Wrong owner');
    const png=await loadRouteAtlasArtwork(artwork);
    const signature=Array.from(new Uint8Array(await png.slice(0,8).arrayBuffer()));
    const poster=await loadItineraryDiagram(artwork);
    const posterHeader=Array.from(new Uint8Array(await poster.slice(0,8).arrayBuffer()));
    const stopIds=artwork.diagram.stops.map(point=>point.id);
    if(JSON.stringify(stopIds)!==JSON.stringify(route.stops.map(stop=>stop.id)))throw Error('Incomplete diagram hotspots');
    const repeated=await collectTripBatch(project,name,[source],target);
    const confirm=async(r)=>{const draft=await read();draft.days[0].items[0].routeDraft=r;return saveTripPlan(project,name,draft);};
    const again=await confirm(route);
    const distinct=await confirm({...route,legs:route.legs.map((l,i)=>i===1?{...l,label:'市巴士'}:l)});
    const newer=distinct.days[0].items[0].routeAtlas;
    const before=await read();
    let invalid=false,conflict=false;
    try {await confirm({...newer.route,legs:[]});}catch{invalid=true;}
    try {await saveTripPlan(project,name,plan);}catch{conflict=true;}
    const after=await read();
    await removeOutputFile('personal-knowledge',newer.artwork.file.id);
    let missing=false;
    try {await loadRouteAtlasArtwork(newer.artwork);}catch{missing=true;}
    await removeOutputFile('personal-knowledge',newer.artwork.diagram.file.id);
    let missingDiagram=false;
    try {await loadItineraryDiagram(newer.artwork);}catch{missingDiagram=true;}
    const repaired=await confirm(newer.route);
    const recovered=repaired.days[0].items[0].routeAtlas.artwork;
    return {project,name,signature,posterHeader,posterSize:poster.size,missingDiagram,diagramRestored:(await loadItineraryDiagram(recovered)).size>0,size:png.size,stops:route.stops.length,repeat:repeated.revision===plan.revision,
      files:[artwork.file.id,again.days[0].items[0].routeAtlas.artwork.file.id],changedKey:newer.artwork.key!==artwork.key,
      invalid,conflict,stable:before.revision===after.revision,missing,restored:(await loadRouteAtlasArtwork(recovered)).size>0,
      staleDraft:!!repaired.days[0].items[0].routeDraft,recoveredId:recovered.file.id,confirmedStops:newer.route.stops.map(s=>s.id),confirmedServices:newer.route.legs.map(l=>l.label)};
  });
  assert.deepEqual(report.signature,[137,80,78,71,13,10,26,10]);
  assert.equal(report.stops,4);
  assert.deepEqual(report.posterHeader,report.signature);
  assert.ok(report.posterSize>1000);
  assert.ok(report.size>1000);
  for(const field of ['repeat','changedKey','invalid','conflict','stable','missing','restored','missingDiagram','diagramRestored'])assert.equal(report[field],true,field);
  assert.equal(report.files[0],report.files[1]);
  assert.equal(report.staleDraft,false);
  await page.reload({timeout:60000});
  const id=await page.evaluate(async ({project,name})=>{
    const {readTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {loadItineraryDiagram,loadRouteAtlasArtwork}=await import('/src/data/maps/routeAtlasArtwork.ts');
    const item=readTripPlan(await readKnowledge(),project,name).days[0].items[0];
    await Promise.all([loadRouteAtlasArtwork(item.routeAtlas.artwork),loadItineraryDiagram(item.routeAtlas.artwork)]);
    return item.routeAtlas.artwork.file.id;
  },report);
  assert.equal(id,report.recoveredId);
  // Exercise recovery from the reader, which also has to reload the same artwork key.
  await page.evaluate(async id=>{const {removeOutputFile}=await import('/src/data/outputFiles.ts');await removeOutputFile('personal-knowledge',id);},id);
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.getByRole('button',{name:'项目管理',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：'+report.name,exact:true}).click();
  await page.getByRole('button',{name:'行程攻略',exact:true}).click();
  const card=page.getByRole('region',{name:'已确认路线插画'});
  await card.getByRole('button',{name:'更新路线图',exact:true}).click();
  await card.locator('img').first().waitFor();
  const afterRepair=await page.evaluate(async ({project,name})=>{
    const {readTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {loadRouteAtlasArtwork,loadItineraryDiagram}=await import('/src/data/maps/routeAtlasArtwork.ts');
    const {route,artwork}=readTripPlan(await readKnowledge(),project,name).days[0].items[0].routeAtlas;
    const files=await Promise.all([loadRouteAtlasArtwork(artwork),loadItineraryDiagram(artwork)]);
    return {stopIds:route.stops.map(s=>s.id),services:route.legs.map(l=>l.label),fileSizes:files.map(f=>f.size)};
  },report);
  // Rechecking a missing picture can improve route/terrain evidence. Its content address may then change.
  assert.deepEqual(afterRepair.stopIds,report.confirmedStops);
  assert.deepEqual(afterRepair.services,report.confirmedServices);
  assert.ok(afterRepair.fileSizes.every(size=>size>1000));
  console.log('Imported/confirmed/reconfirmed/edited/reloaded, rejected stale & invalid saves, restored missing PNG from the outcome note. PNG bytes:',report.size);
} finally {await browser.close();}
