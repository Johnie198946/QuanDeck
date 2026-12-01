import assert from 'node:assert/strict';
import {applyTripSource,emptyTripPlan,hasTripDays,tripItemPlaces,tripSourceFromTurn} from '../src/data/tripPlan';
import {collectIntoTrip,collectTripSources,readTripPlan,saveTripPlan} from '../ui/workbench/tripPlanStore';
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
  const initial=emptyTripPlan('周末');
  const saved=applyTripSource(initial,source,'ideas');
  assert.equal(saved.days[0].items.length,0);
  assert.equal(saved.ideas[0].images.length,2);
  assert.equal(applyTripSource(saved,source,'ideas'),saved);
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
  console.log('trip planner: day imports, attachments, map coordinates, retry, scoped revision, conflict and project isolation passed');
}
void run().catch(error=>{console.error(error);process.exitCode=1;});
