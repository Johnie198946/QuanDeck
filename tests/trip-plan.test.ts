import assert from 'node:assert/strict';
import {applyTripSource,emptyTripPlan,hasTripDays,tripItemPlaces,tripSourceFromTurn} from '../src/data/tripPlan';
import {resolveTripScheduleStops} from '../ui/workbench/map/tripSchedulePlaces';
import {clipMap,clipMapPictures,routeClipPictures} from '../src/data/maps/tripClipGeography';
import {tripWithCollection} from '../ui/workbench/tripCollectionGuide';
import {tripItemMap,tripMapData} from '../src/data/maps/tripMapData';
import {collectIntoTrip,collectTripSources,readTripPlan,saveTripPlan} from '../ui/workbench/tripPlanStore';
import {addCollectionToTrip,getProjectSpaceCollection,removeCollectionMaterial} from '../ui/workbench/projectSpaceCollectionData';
import {projectMaterialUsage} from '../ui/workbench/projectMaterialUsage';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {KNOWLEDGE_STORAGE_KEY} from '../src/data/knowledgeNotes';
import {mutateKnowledge,readKnowledge} from '../src/data/knowledgeStore';
import {findWorkbenchFile} from '../src/data/workbenchTaskBrief';
import {createEmptySnapshot} from '../src/data/projectStorage';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(key:string)=>storage.get(key) ?? null,setItem:(key:string,value:string)=>storage.set(key,value),
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});

async function run(){
  const project='trip-test',other='another-project';
  const file={id:'photo-a',name:'站台.png',size:300,type:'image/png'};
  const source=tripSourceFromTurn({id:'reply',attempt:'a',at:'2026-12-01',status:'answered',question:'周末怎么安排？',
    materials:[{kind:'file',file}],reply:{source:'local',text:[
      '雨天留意步道路况。','### Day 1 — 河岸','- [河岸入口](https://www.openstreetmap.org/?mlat=35&mlon=140)','- 到车站取行李',
      '**第二天｜街市**','参观市场，预留午餐时间。','![现场照片](https://example.org/photos/market.jpg)'
    ].join('\n')}});
  const stops=tripItemPlaces({id:'route',title:'路线',images:[],place:{label:'确认入口',lat:35,lon:140},
    body:'[入口](https://www.openstreetmap.org/?mlat=35&mlon=140) 到 [小站](https://www.openstreetmap.org/?mlat=36&mlon=141)'});
  assert.deepEqual(stops.map(stop=>stop.label),['确认入口','小站']);
  const clipSource={receiptId:'row',taskId:'task',projectId:'trip-test',quote:'在拱门下停留约一个小时。',offset:30};
  const receiptBody='### 1. 港口博物馆｜展览\n\n![入口](https://example.org/harbor.jpg)\n\n在**拱门**下停留约一个小时。\n\n### 2. 森林公园｜散步\n\n![森林](https://example.org/forest.jpg)\n\n步道很长。';
  const sightMap=clipMap(clipSource.quote,clipSource,receiptBody,'东岸')!;
  assert.deepEqual(sightMap.stops?.map(point=>[point.label,point.address]),[['港口博物馆','港口博物馆 东岸']]);
  assert.deepEqual(clipMapPictures(sightMap).map(p=>p.url),['https://example.org/harbor.jpg']);
  assert.equal(clipMap(clipSource.quote,clipSource,receiptBody+'\n\n'+clipSource.quote),undefined,'duplicate quotes in separate sections are ambiguous');
  assert.deepEqual(routeClipPictures('从车站到港口博物馆。',sightMap.stops!),clipMapPictures(sightMap));
  assert.deepEqual(routeClipPictures('从海滨到山顶。',sightMap.stops!),[]);
  const initial=emptyTripPlan('周末');
  const saved=applyTripSource(initial,source,'ideas');
  assert.equal(saved.days[0].items.length,0);
  assert.equal(saved.ideas[0].images.length,2);
  assert.equal(applyTripSource(saved,source,'ideas'),saved);
  const legacy={...saved.ideas[0],title:'我的手动名称',images:[],body:clipSource.quote};
  const enhanced={...source,map:sightMap,images:clipMapPictures(sightMap),title:'港口博物馆',originalTitle:clipSource.quote,text:clipSource.quote};
  const preserved=tripWithCollection({...initial,ideas:[legacy]},[enhanced]);
  assert.equal(preserved.ideas.length,1);
  assert.equal(preserved.ideas[0].title,'我的手动名称');
  assert.equal(preserved.ideas[0].map?.stops?.[0].label,'港口博物馆');
  assert.equal(preserved.ideas[0].images[0].url,'https://example.org/harbor.jpg');
  let lookups=0;
  const known={id:'local-venue',title:'已知入口',place:{label:'入口',lat:1,lon:2},body:'',images:[]};
  const exact=async()=>{lookups++;return {lat:30,lon:140,placeId:'exact'};};
  const similar={...preserved.ideas[0],id:'same-venue'};
  const resolved=await resolveTripScheduleStops([...preserved.ideas,similar,known],exact);
  assert.equal(lookups,1,'shared stops and known coordinates do not generate redundant queries');
  assert.equal(resolved.get(similar.id)?.[0].lat,30);
  assert.equal(resolved.get(known.id)?.[0].lon,2);
  assert.equal(preserved.ideas[0].map?.stops?.[0].lat,undefined,'provider coordinates are never written into the saved plan');
  await resolveTripScheduleStops(preserved.ideas,exact);
  assert.equal(lookups,1,'editing dates can reuse the recent coordinate match');
  const days=applyTripSource(saved,source,'days');
  assert.deepEqual(days.days.map(day=>day.title),['河岸','街市']);
  assert.equal(days.days[0].items.length,2);
  assert.deepEqual(days.days[0].items[0].place,{label:'河岸入口',lat:35,lon:140});
  assert.equal(days.days[1].items[0].images[0].url,'https://example.org/photos/market.jpg');
  assert.equal(days.ideas.at(-1)?.body,'雨天留意步道路况。');
  assert.equal(days.ideas.at(-1)?.images[0].file?.id,'photo-a');
  assert.equal(applyTripSource(days,source,'days'),days);
  const revise={id:'revision',title:'改第二天',text:'第２天：港口\n09:00 出发前往港口。',images:[]};
  const replaced=applyTripSource(days,revise,'replace-days');
  assert.equal(replaced.days[0],days.days[0]);
  assert.equal(replaced.ideas,days.ideas);
  assert.equal(replaced.days[1].items.length,1);
  assert.equal(replaced.days[1].title,'港口');
  assert.equal(applyTripSource(replaced,revise,'replace-days'),replaced);
  assert.throws(()=>applyTripSource(replaced,{...revise,text:'Day 2'},'replace-days'),/空白/);
  assert.equal(hasTripDays('```md\nDay 1\n```'),false);
  assert.equal(hasTripDays('Day 900000000'),false);
  assert.equal(hasTripDays('请调整第二天的活动'),false);
  assert.throws(()=>applyTripSource(initial,source,{dayId:'wrong'}),/已删除/);
  const write=await saveTripPlan(project,'周末',days);
  assert.equal(write.revision,1);
  await Promise.all([collectIntoTrip(project,'周末',revise,'days'),collectIntoTrip(project,'周末',revise,'days')]);
  const latest=readTripPlan(await readKnowledge(),project,'周末');
  assert.equal(latest.revision,2);
  await assert.rejects(()=>saveTripPlan(project,'周末',write),/其他窗口/);
  assert.equal(readTripPlan(await readKnowledge(),other,'另一个项目').revision,0);

  const fragment='已归入本项目 ![站台](attachment:photo-a)';
  await mutateKnowledge(lib=>{
    const when='2026-12-01';
    lib.notes.push({...blankNote('snippet'),title:'行前手记',body:'不会分享整篇笔记',attachments:[file,{...file,id:'private'}],
      projectQuotes:[{id:'visible',text:fragment,projectId:project,lineIndex:0,at:when},{id:'hidden',text:'无关项目的句子',projectId:other,lineIndex:1,at:when}]});
  });
  const lib=await readKnowledge();
  const fragments=collectTripSources(lib,project);
  assert.equal(fragments.length,1);
  assert.equal(fragments[0].text,fragment);
  assert.equal(fragments[0].images[0].noteId,'snippet');
  assert.deepEqual(fragments[0].images.map(image=>image.file?.id),['photo-a']);
  const item=latest.ideas[0];
  const snapshot=createEmptySnapshot({id:project,name:'周末'});
  assert.deepEqual(findWorkbenchFile(snapshot,lib,{kind:'trip',itemId:item.id},file.id),file);
  assert.equal(findWorkbenchFile(snapshot,lib,{kind:'trip',itemId:'another-item'},file.id),undefined);
  snapshot.project.id=other;
  assert.equal(findWorkbenchFile(snapshot,lib,{kind:'trip',itemId:item.id},file.id),undefined);
  const copies:string[]=[];
  const owned={...file,id:'delivery-stable-copy'};
  Object.assign(window,{quandeckDesktop:{
    readKnowledge:async()=>storage.get(KNOWLEDGE_STORAGE_KEY) ?? null,
    compareKnowledge:async(original:string|null,value:string)=>{
      if ((storage.get(KNOWLEDGE_STORAGE_KEY) ?? null)!==original) return false;
      storage.set(KNOWLEDGE_STORAGE_KEY,value);return true;
    },
    copyCanvasFile:async(note:string,id:string,target:string)=>{
      assert.deepEqual([note,id,target],['snippet',file.id,project]);copies.push(id);return owned;
    },
  }});
  const fragmentSource=fragments[0];
  const badSource={...fragmentSource,images:[{...fragmentSource.images[0],file:{...file,id:'private'}}]};
  await assert.rejects(collectIntoTrip(project,'周末',badSource,'ideas'),/取消归档/);
  const drafted=applyTripSource(applyTripSource(latest,fragmentSource,'ideas'),fragmentSource,{dayId:latest.days[0].id});
  const frozen=await saveTripPlan(project,'周末',drafted);
  assert.deepEqual(copies,[file.id]);
  const included=frozen.ideas.find(item=>item.sourceId===fragmentSource.id)!;
  assert.deepEqual(included.images,[{name:file.name,file:owned,storageId:project}]);
  assert.match(included.body,/attachment:delivery-stable-copy/);
  await mutateKnowledge(library=>{library.notes=library.notes.filter(note=>note.id!=='snippet');});
  snapshot.project.id=project;
  const afterRemoval=await readKnowledge();
  assert.deepEqual(findWorkbenchFile(snapshot,afterRemoval,{kind:'trip',itemId:included.id},owned.id),owned);
  assert.deepEqual(readTripPlan(afterRemoval,project,'周末').ideas.at(-1),included);
  const beach='沙滩步道',museum='旧港博物馆';
  const museumBody='### '+museum+'\n\n![馆内](https://example.org/photo.jpg)\n\n[参观说明](https://example.org/info)';
  await mutateKnowledge(library=>{library.notes.push({...blankNote('receipt-origin'),records:[
    {id:'beach',title:beach,body:'下午散步。',createdAt:'2026-12-01',project:{id:project,name:'周末'}},
    {id:'museum',title:museum,body:museumBody,createdAt:'2026-12-02',project:{id:project,name:'周末'}},
  ]});});
  const clips=getProjectSpaceCollection(await readKnowledge(),project,snapshot);
  const ids=['beach','museum'].map(key=>clips.find(row=>row.recordId===key)!.id);
  await assert.rejects(addCollectionToTrip(snapshot,[ids[0],'removed']),/已被移除/);
  const merged=await addCollectionToTrip(snapshot,ids);
  assert.deepEqual(merged.ideas.slice(-2).map(item=>item.title),[beach,museum]);
  assert.equal(merged.ideas.at(-1)?.body,museumBody);
  assert.equal(merged.ideas.at(-1)?.images[0].url,'https://example.org/photo.jpg');
  assert.equal((await addCollectionToTrip(snapshot,ids)).revision,merged.revision);
  await assert.rejects(addCollectionToTrip(createEmptySnapshot({id:other,name:'另一个项目'}),ids),/已被移除/);
  const material=clips.find(row=>row.id===ids[1])!;
  assert.equal(projectMaterialUsage(material,snapshot,await readKnowledge()).some(use=>use.kind==='guide'),true);
  await removeCollectionMaterial(snapshot.project,material);
  assert.equal(readTripPlan(await readKnowledge(),project,'周末').ideas.at(-1)?.body,museumBody);
  // A directions link saved before route-aware trip maps must work after reopening the project.
  const routeUrl='https://www.google.com/maps/dir/?api=1&origin=Hotel&origin_place_id=ChIJorigin&waypoints=Port&destination=Museum&destination_place_id=ChIJdestination&travelmode=driving';
  const routeBody='出发前确认路况。\n\n[驾车导航]('+routeUrl+')';
  await mutateKnowledge(library=>library.notes.push({...blankNote('route-clips'),records:[
    {id:'directions',title:'从酒店到博物馆',body:routeBody,createdAt:'2026-12-02',project:{id:project,name:'周末'}},
  ]}));
  const routeClip=getProjectSpaceCollection(await readKnowledge(),project,snapshot).find(row=>row.recordId==='directions')!;
  await addCollectionToTrip(snapshot,[routeClip.id]);
  const savedRoute=readTripPlan(await readKnowledge(),project,'周末').ideas.at(-1)!;
  const routeMap=tripItemMap(savedRoute)!;
  assert.equal(savedRoute.body,routeBody);
  assert.deepEqual(routeMap.stops.map(p=>p.label),['Hotel','Port','Museum']);
  assert.deepEqual(routeMap.stops.map(p=>p.placeId),['ChIJorigin',undefined,'ChIJdestination']);
  assert.deepEqual(routeMap.legs.map(l=>[l.from,l.to,l.mode]),[[0,1,'driving'],[1,2,'driving']]);
  const prose={...savedRoute,id:'nomap',body:'可以下午逛一逛。'};
  assert.equal(tripItemMap(prose),undefined);
  assert.equal(tripItemMap({...prose,place:{label:'失效坐标',lat:120,lon:91}}),undefined);
  const bike={...savedRoute,id:'bike',body:['~~~quandeck-route',JSON.stringify({version:1,title:'沿海',
    stops:[{id:'a',kind:'place',label:'北门',lat:1,lon:2},{id:'b',kind:'place',label:'南门',lat:3,lon:4}],
    legs:[{from:'a',to:'b',mode:'bicycling',label:'海岸线'}]}),'~~~'].join('\n')};
  assert.deepEqual(tripItemMap(bike)?.legs,[{from:0,to:1,mode:'bicycling',departure:undefined,label:'海岸线'}]);
  assert.equal(tripItemMap({...prose,body:'~~~text\n'+routeUrl+'\n~~~'}),undefined);
  const points=[{...prose,id:'a',place:{label:'码头',lat:1,lon:2}},{...prose,id:'b',place:{label:'车站',lat:3,lon:4}}];
  assert.equal(tripMapData([...points,savedRoute])?.legs.length,2,'unplanned places must not generate connections');
  assert.equal(tripMapData(points,[[points[0]],[points[1]]])?.legs.length,0,'separate days must not create an implicit leg');
  assert.equal(tripMapData([...points,prose],[[points[0],prose,points[1]]])?.legs.length,0,'do not bridge missing stops');
  assert.equal(tripMapData(points,[points])?.legs[0].mode,'transit');
  console.log('Ordered collection clips, preserved links and photos, independent edits, atomic selection and project scope passed.');
  console.log('trip planner: day imports, attachments, map coordinates, retry, scoped revision, conflict and project isolation passed');
}
void run().catch(error=>{console.error(error);process.exitCode=1;});
